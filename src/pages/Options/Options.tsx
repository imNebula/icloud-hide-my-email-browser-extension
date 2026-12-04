import React, { useState, useEffect, useContext } from 'react';
import './Options.css';
import { useBrowserStorageState } from '../../hooks';
import ICloudClient, { PremiumMailSettings } from '../../iCloudClient';
import {
  Spinner,
  LoadingButton,
  ErrorMessage,
  TitledComponent,
  Link,
  LanguageSwitcher,
} from '../../commonComponents';
import startCase from 'lodash.startcase';
import isEqual from 'lodash.isequal';
import { DEFAULT_STORE } from '../../storage';
import { MessageType, SyncAuthResponseData } from '../../messages';
import browser from 'webextension-polyfill';
import { LanguageCode, resolveLanguage } from '../../languages';
import { OPTIONS_MESSAGES } from './messages';

const OptionsLanguageContext = React.createContext<LanguageCode>('en-US');

const useOptionsMessages = () => {
  const language = useContext(OptionsLanguageContext);
  return OPTIONS_MESSAGES[language];
};

const SelectFwdToForm = () => {
  const copy = useOptionsMessages();
  const [selectedFwdToEmail, setSelectedFwdToEmail] = useState<string>();
  const [fwdToEmails, setFwdToEmails] = useState<string[]>();
  const [isFetching, setIsFetching] = useState(true);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isSignedOut, setIsSignedOut] = useState(false);
  const [listHmeError, setListHmeError] = useState<string>();
  const [updateFwdToError, setUpdateFwdToError] = useState<string>();
  const [saveSucceeded, setSaveSucceeded] = useState(false);
  const [clientState, setClientState, isClientStateLoading] =
    useBrowserStorageState('clientState', undefined);

  useEffect(() => {
    const fetchHmeList = async () => {
      setListHmeError(undefined);
      setIsSignedOut(false);
      setIsFetching(true);

      const setupUrl = clientState?.setupUrl;
      if (setupUrl === undefined) {
        const result = (await browser.runtime.sendMessage({
          type: MessageType.SyncAuth,
        })) as SyncAuthResponseData | undefined;
        if (result?.authenticated && result.clientState?.setupUrl) {
          setClientState(result.clientState);
          return;
        }
      }

      if (setupUrl === undefined) {
        setIsSignedOut(true);
        setIsFetching(false);
        return;
      }

      const client = new ICloudClient(setupUrl);
      const isClientAuthenticated = await client.isAuthenticated();
      if (!isClientAuthenticated) {
        setIsSignedOut(true);
        setIsFetching(false);
        return;
      }

      try {
        const pms = new PremiumMailSettings(client);
        const result = await pms.listHme();
        setFwdToEmails((prevState) =>
          isEqual(prevState, result.forwardToEmails)
            ? prevState
            : result.forwardToEmails
        );
        setSelectedFwdToEmail(result.selectedForwardTo);
      } catch (e) {
        setListHmeError(e.toString());
      } finally {
        setIsFetching(false);
      }
    };

    if (!isClientStateLoading) {
      fetchHmeList().catch((error) => {
        setListHmeError(String(error));
        setIsFetching(false);
      });
    }
  }, [setClientState, clientState?.setupUrl, isClientStateLoading]);

  const onSelectedFwdToSubmit = async (
    event: React.FormEvent<HTMLFormElement>
  ) => {
    event.preventDefault();
    setIsSubmitting(true);
    setUpdateFwdToError(undefined);
    setSaveSucceeded(false);

    if (clientState === undefined) {
      // Entering this branch of the control flow should not be possible
      // as the client state is validated prior to rendering the form that
      // triggered this event handler.
      console.error('onSelectedFwdToSubmit: clientState is undefined');
      setUpdateFwdToError(copy.signedOutCta);
    } else if (selectedFwdToEmail) {
      try {
        const client = new ICloudClient(
          clientState.setupUrl,
          clientState.webservices
        );
        const pms = new PremiumMailSettings(client);
        await pms.updateForwardToHme(selectedFwdToEmail);
        setSaveSucceeded(true);
      } catch (e) {
        setUpdateFwdToError(e.toString());
      }
    } else {
      setUpdateFwdToError(copy.noForwardToSelected);
    }
    setIsSubmitting(false);
  };

  if (isFetching) {
    return <Spinner />;
  }

  if (isSignedOut) {
    return <ErrorMessage>{copy.signedOutCta}</ErrorMessage>;
  }

  if (listHmeError !== undefined) {
    return <ErrorMessage>{listHmeError}</ErrorMessage>;
  }

  return (
    <form className="space-y-3" onSubmit={onSelectedFwdToSubmit}>
      {fwdToEmails?.map((fwdToEmail, key) => (
        <label
          className={`hme-choice ${
            fwdToEmail === selectedFwdToEmail ? 'is-selected' : ''
          }`}
          htmlFor={`radio-${key}`}
          key={key}
        >
          <input
            onChange={() => {
              setSelectedFwdToEmail(fwdToEmail);
              setSaveSucceeded(false);
            }}
            checked={fwdToEmail === selectedFwdToEmail}
            id={`radio-${key}`}
            type="radio"
            disabled={isSubmitting}
            name="fwdto-radio"
          />
          <span>{fwdToEmail}</span>
        </label>
      ))}
      <LoadingButton loading={isSubmitting}>{copy.saveUpdates}</LoadingButton>
      {saveSucceeded && (
        <div className="hme-callout hme-callout--success" role="status">
          {copy.savedConfirmation}
        </div>
      )}
      {updateFwdToError && <ErrorMessage>{updateFwdToError}</ErrorMessage>}
    </form>
  );
};

const Disclaimer = () => {
  const copy = useOptionsMessages();

  return (
    <div className="space-y-2 text-sm text-slate-600 leading-relaxed">
      <p>{copy.disclaimerIndependent}</p>
      <p>
        {copy.disclaimerOriginalBeforeLink}
        <Link href="https://twitter.com/dedoussis">Dimitrios Dedoussis</Link>
        {copy.disclaimerOriginalAfterLink}
      </p>
      <p>
        {copy.disclaimerRepoBeforeLink}
        <Link href="https://github.com/imNebula/icloud-hide-my-email-browser-extension">
          GitHub
        </Link>
        {copy.disclaimerRepoAfterLink}
      </p>
      <p>{copy.disclaimerLicense}</p>
    </div>
  );
};

const AutofillForm = () => {
  const copy = useOptionsMessages();
  const [options, setOptions] = useBrowserStorageState(
    'iCloudHmeOptions',
    DEFAULT_STORE.iCloudHmeOptions
  );

  const autofillLabels: Record<string, string> = copy.autofillLabels;

  return (
    <form className="space-y-3">
      {Object.entries(options.autofill).map(([key, value]) => (
        <label
          className={`hme-choice ${value ? 'is-selected' : ''}`}
          htmlFor={`checkbox-${key}`}
          key={key}
        >
          <input
            onChange={() =>
              setOptions({
                ...options,
                autofill: { ...options.autofill, [key]: !value },
              })
            }
            checked={value}
            id={`checkbox-${key}`}
            type="checkbox"
            name={`checkbox-${key}`}
          />
          <span>{autofillLabels[key] || startCase(key)}</span>
        </label>
      ))}
    </form>
  );
};

const Options = () => {
  const [savedLanguage, setLanguage, isLanguageLoading] =
    useBrowserStorageState('language', undefined);
  const language = resolveLanguage(savedLanguage);
  const copy = OPTIONS_MESSAGES[language];

  useEffect(() => {
    document.documentElement.lang = language;
    document.title = copy.pageTitle;
  }, [language, copy.pageTitle]);

  if (isLanguageLoading) {
    return (
      <div className="hme-app max-w-3xl w-11/12 m-auto py-8">
        <Spinner />
      </div>
    );
  }

  return (
    <OptionsLanguageContext.Provider value={language}>
      <div className="hme-app max-w-3xl w-11/12 m-auto py-8">
        <TitledComponent title="Hide My Email" subtitle={copy.subtitle}>
          <div className="flex justify-end">
            <LanguageSwitcher value={language} onChange={setLanguage} />
          </div>
          <div>
            <h3 className="font-bold text-lg mb-3">{copy.disclaimerHeading}</h3>
            <Disclaimer />
          </div>
          <div>
            <h3 className="font-bold text-lg mb-3">{copy.forwardToHeading}</h3>
            <SelectFwdToForm />
          </div>
          <div>
            <h3 className="font-bold text-lg mb-3">{copy.autofillHeading}</h3>
            <AutofillForm />
          </div>
        </TitledComponent>
      </div>
    </OptionsLanguageContext.Provider>
  );
};

export default Options;
