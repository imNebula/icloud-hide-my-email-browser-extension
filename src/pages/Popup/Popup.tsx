import React, {
  useState,
  Dispatch,
  useEffect,
  useMemo,
  useContext,
  useRef,
  ButtonHTMLAttributes,
  DetailedHTMLProps,
  ReactNode,
  ReactElement,
} from 'react';
import { LanguageCode, resolveLanguage } from '../../languages';
import { RUNTIME_MESSAGES } from '../../runtimeMessages';
import { POPUP_MESSAGES } from './messages';
import ICloudClient, {
  PremiumMailSettings,
  HmeEmail,
} from '../../iCloudClient';
import './Popup.css';
import { useBrowserStorageState } from '../../hooks';
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome';
import {
  faRefresh,
  faClipboard,
  faCheck,
  faList,
  faSignOut,
  IconDefinition,
  faPlus,
  faTrashAlt,
  faBan,
  faSearch,
  faInfoCircle,
  faExternalLink,
  faQuestionCircle,
  faPen,
} from '@fortawesome/free-solid-svg-icons';
import { faFirefoxBrowser } from '@fortawesome/free-brands-svg-icons';
import {
  MessageType,
  SyncAuthRequestData,
  SyncAuthResponseData,
  sendMessageToTab,
} from '../../messages';
import {
  ErrorMessage,
  LanguageSwitcher,
  LoadingButton,
  Spinner,
  TitledComponent,
  Link,
} from '../../commonComponents';
import { Store } from '../../storage';

import browser from 'webextension-polyfill';
import Fuse from 'fuse.js';
import isEqual from 'lodash.isequal';
import {
  PopupAction,
  PopupState,
  AuthenticatedAction,
  STATE_MACHINE_TRANSITIONS,
  AuthenticatedAndManagingAction,
} from './stateMachine';
import { CONTEXT_MENU_ITEM_ID } from '../Background/constants';
import { isFirefox } from '../../browserUtils';

type TransitionCallback<T extends PopupAction> = (action: T) => void;

type LanguageContextValue = {
  language: LanguageCode;
  setLanguage: (code: LanguageCode) => void;
};

const LanguageContext = React.createContext<LanguageContextValue>({
  language: 'en-US',
  setLanguage: () => undefined,
});

const usePopupLanguage = () => {
  const { language, setLanguage } = useContext(LanguageContext);
  const headerRight = (
    <LanguageSwitcher value={language} onChange={setLanguage} compact />
  );
  return {
    language,
    setLanguage,
    messages: POPUP_MESSAGES[language],
    headerRight,
  };
};

const SignInInstructions = () => {
  const { messages, headerRight } = usePopupLanguage();
  const copy = messages.signIn;
  const userguideUrl = browser.runtime.getURL('userguide.html');

  return (
    <TitledComponent
      title="Hide My Email"
      subtitle={copy.subtitle}
      compactHeader
      headerRight={headerRight}
    >
      <div className="space-y-4">
        <div className="text-sm space-y-2 text-slate-600">
          <p>
            {copy.introBeforeLink}
            <Link href="https://icloud.com" aria-label={copy.icloudAriaLabel}>
              icloud.com
            </Link>
            {copy.introAfterLink}
          </p>
          <p>
            {copy.verifyBefore2fa}
            <span className="font-semibold text-slate-800">
              {copy.twoFactorAuth}
            </span>
            {copy.verifyBetween}
            <span className="font-semibold text-slate-800">
              {copy.trustBrowser}
            </span>
            {copy.verifyAfter}
          </p>
        </div>
        <div className="hme-callout" role="alert">
          <FontAwesomeIcon icon={faInfoCircle} className="mt-0.5" />
          <span className="sr-only">{copy.infoSrLabel}</span>
          <div>
            <span className="font-semibold">{copy.keepSignedInPrefix}</span>
            {copy.keepSignedInBeforeBold}
            <span className="font-semibold">{copy.keepSignedInBold}</span>
            {copy.keepSignedInAfterBold}
          </div>
        </div>
        <div className="hme-callout hme-callout--warn" role="alert">
          <FontAwesomeIcon icon={faBan} className="mt-0.5" />
          <span className="sr-only">{copy.warningSrLabel}</span>
          <div>
            <span className="font-semibold">{copy.passkeyPrefix}</span>
            {copy.passkeyBeforeBold}
            <span className="font-semibold">{copy.passkeyBold}</span>
            {copy.passkeyAfterBold}
          </div>
        </div>
        <div className="hme-callout" role="alert">
          <FontAwesomeIcon icon={faInfoCircle} className="mt-0.5" />
          <span className="sr-only">{copy.infoSrLabel}</span>
          <div>
            <span className="font-semibold">{copy.privacyPrefix}</span>
            {copy.privacyBeforeBold}
            <span className="font-semibold">{copy.privacyBold}</span>
            {copy.privacyMiddle}
            <Link
              href="https://github.com/imNebula/icloud-hide-my-email-browser-extension"
              aria-label={copy.githubAriaLabel}
            >
              GitHub
            </Link>
            {copy.privacyAfterLink}
          </div>
        </div>
        {isFirefox && (
          <div className="hme-callout" role="alert">
            <FontAwesomeIcon icon={faFirefoxBrowser} className="mt-0.5" />
            <span className="sr-only">{copy.infoSrLabel}</span>
            <div>
              {copy.firefoxBeforeLink}
              <Link
                href="https://support.mozilla.org/en-US/kb/containers"
                aria-label={copy.firefoxLinkAriaLabel}
              >
                {copy.firefoxLinkLabel}
              </Link>
              {copy.firefoxAfterLink}
            </div>
          </div>
        )}
        <div className="grid grid-cols-2 gap-3">
          <a
            href={userguideUrl}
            target="_blank"
            rel="noreferrer"
            className="hme-btn hme-btn--ghost hme-btn--block"
            aria-label={copy.helpAriaLabel}
          >
            <FontAwesomeIcon icon={faQuestionCircle} />
            {copy.helpButton}
          </a>
          <a
            href="https://icloud.com"
            target="_blank"
            rel="noreferrer"
            className="hme-btn hme-btn--primary hme-btn--block"
            aria-label={copy.goToICloudAriaLabel}
          >
            <FontAwesomeIcon icon={faExternalLink} /> {copy.goToICloudButton}
          </a>
        </div>
      </div>
    </TitledComponent>
  );
};

const ReservationResult = (props: { hme: HmeEmail }) => {
  const { messages } = usePopupLanguage();
  const [feedback, setFeedback] = useState<'copied' | 'filled'>();
  const [actionError, setActionError] = useState<string>();
  const feedbackTimerRef = useRef<number | undefined>(undefined);

  useEffect(() => {
    return () => {
      if (feedbackTimerRef.current !== undefined) {
        window.clearTimeout(feedbackTimerRef.current);
      }
    };
  }, []);

  const showTemporaryFeedback = (next: 'copied' | 'filled') => {
    if (feedbackTimerRef.current !== undefined) {
      window.clearTimeout(feedbackTimerRef.current);
    }
    setFeedback(next);
    feedbackTimerRef.current = window.setTimeout(() => {
      setFeedback(undefined);
    }, 1800);
  };

  const onCopyToClipboardClick = async () => {
    setActionError(undefined);
    try {
      await navigator.clipboard.writeText(props.hme.hme);
      showTemporaryFeedback('copied');
    } catch {
      setActionError(messages.reservation.copyFailed);
    }
  };

  const onAutofillClick = async () => {
    setActionError(undefined);
    try {
      await sendMessageToTab(MessageType.Autofill, props.hme.hme);
      showTemporaryFeedback('filled');
    } catch (e) {
      setActionError(e.toString());
    }
  };

  return (
    <div className="hme-callout hme-callout--success space-y-3" role="alert">
      <p>
        <strong>{props.hme.hme}</strong> {messages.reservation.reservedSuffix}
      </p>
      <div className="grid grid-cols-2 gap-2 w-full">
        <button
          type="button"
          className="hme-btn hme-btn--success hme-btn--block"
          onClick={onCopyToClipboardClick}
        >
          <FontAwesomeIcon
            icon={feedback === 'copied' ? faCheck : faClipboard}
          />
          {feedback === 'copied'
            ? messages.reservation.copied
            : messages.reservation.copy}
        </button>
        <button
          type="button"
          className="hme-btn hme-btn--success hme-btn--block"
          onClick={onAutofillClick}
        >
          <FontAwesomeIcon icon={faCheck} />
          {feedback === 'filled'
            ? messages.reservation.filled
            : messages.reservation.autofill}
        </button>
      </div>
      {actionError && <ErrorMessage>{actionError}</ErrorMessage>}
    </div>
  );
};

const FooterButton = (
  props: { label: string; icon: IconDefinition } & DetailedHTMLProps<
    ButtonHTMLAttributes<HTMLButtonElement>,
    HTMLButtonElement
  >
) => {
  const { label, icon, className, ...buttonProps } = props;
  return (
    <button
      className={`hme-btn hme-btn--ghost ${className || ''}`}
      {...buttonProps}
    >
      <FontAwesomeIcon icon={icon} />
      {label}
    </button>
  );
};

async function performDeauthSideEffects(language: LanguageCode): Promise<void> {
  await browser.contextMenus
    .update(CONTEXT_MENU_ITEM_ID, {
      title: RUNTIME_MESSAGES[language].signedOutCta,
      enabled: false,
    })
    .catch(console.debug);
}

const SignOutButton = (props: {
  callback: TransitionCallback<'SIGN_OUT'>;
  client: ICloudClient;
  onClearClientState: () => void;
}) => {
  const { language, messages } = usePopupLanguage();
  return (
    <FooterButton
      className="w-full"
      onClick={async () => {
        await props.client.signOut();
        props.onClearClientState();
        performDeauthSideEffects(language);
        props.callback('SIGN_OUT');
      }}
      label={messages.signOut}
      icon={faSignOut}
    />
  );
};

const HmeGenerator = (props: {
  callback: TransitionCallback<AuthenticatedAction>;
  client: ICloudClient;
  onClearClientState: () => void;
}) => {
  const { messages, headerRight } = usePopupLanguage();
  const copy = messages.generator;
  const [hmeEmail, setHmeEmail] = useState<string>();
  const [hmeError, setHmeError] = useState<string>();

  const [reservedHme, setReservedHme] = useState<HmeEmail>();
  const [reserveError, setReserveError] = useState<string>();

  const [isEmailRefreshSubmitting, setIsEmailRefreshSubmitting] =
    useState(false);
  const [isUseSubmitting, setIsUseSubmitting] = useState(false);
  const [tabHost, setTabHost] = useState('');
  const [fwdToEmail, setFwdToEmail] = useState<string>();

  const [note, setNote] = useState<string>();
  const [label, setLabel] = useState<string>();

  useEffect(() => {
    const fetchHmeList = async () => {
      setHmeError(undefined);
      try {
        const pms = new PremiumMailSettings(props.client);
        const result = await pms.listHme();
        setFwdToEmail(result.selectedForwardTo);
      } catch (e) {
        setHmeError(e.toString());
      }
    };

    fetchHmeList();
  }, [props.client]);

  useEffect(() => {
    const fetchHmeEmail = async () => {
      setHmeError(undefined);
      setIsEmailRefreshSubmitting(true);
      try {
        const pms = new PremiumMailSettings(props.client);
        setHmeEmail(await pms.generateHme());
      } catch (e) {
        setHmeError(e.toString());
      } finally {
        setIsEmailRefreshSubmitting(false);
      }
    };

    fetchHmeEmail();
  }, [props.client]);

  useEffect(() => {
    const getTabHost = async () => {
      const [tab] = await browser.tabs.query({
        active: true,
        lastFocusedWindow: true,
      });
      const tabUrl = tab?.url;
      if (tabUrl !== undefined) {
        const { hostname } = new URL(tabUrl);
        setTabHost(hostname);
        setLabel(hostname);
      }
    };

    getTabHost().catch(console.error);
  }, []);

  const onEmailRefreshClick = async () => {
    setIsEmailRefreshSubmitting(true);
    setReservedHme(undefined);
    setHmeError(undefined);
    setReserveError(undefined);
    try {
      const pms = new PremiumMailSettings(props.client);
      setHmeEmail(await pms.generateHme());
    } catch (e) {
      setHmeError(e.toString());
    }
    setIsEmailRefreshSubmitting(false);
  };

  const onUseSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setIsUseSubmitting(true);
    setReservedHme(undefined);
    setReserveError(undefined);

    if (hmeEmail !== undefined) {
      try {
        const pms = new PremiumMailSettings(props.client);
        setReservedHme(
          await pms.reserveHme(hmeEmail, label || tabHost, note || undefined)
        );
        setLabel(undefined);
        setNote(undefined);
      } catch (e) {
        setReserveError(e.toString());
      }
    }
    setIsUseSubmitting(false);
  };

  const isReservationFormDisabled =
    isEmailRefreshSubmitting || hmeEmail == reservedHme?.hme;

  return (
    <TitledComponent
      title="Hide My Email"
      subtitle={tabHost ? copy.subtitleForHost(tabHost) : copy.subtitleDefault}
      compactHeader
      headerRight={headerRight}
      footer={
        <div className="grid grid-cols-2 gap-2.5">
          <FooterButton
            onClick={() => props.callback('MANAGE')}
            icon={faList}
            label={copy.manageAddresses}
            className="w-full"
          />
          <SignOutButton {...props} />
        </div>
      }
    >
      <div
        className={`hme-email-card ${
          isEmailRefreshSubmitting ? 'is-loading' : ''
        }`}
      >
        <div className="hme-email-row">
          <button
            className="hme-icon-btn"
            onClick={onEmailRefreshClick}
            aria-label={copy.refreshAriaLabel}
            type="button"
          >
            <FontAwesomeIcon icon={faRefresh} spin={isEmailRefreshSubmitting} />
          </button>
          <div className="hme-email-address">
            {hmeEmail || copy.generatingAddress}
          </div>
        </div>
        {fwdToEmail !== undefined && (
          <p className="hme-email-meta">
            {copy.forwardingToPrefix}
            {fwdToEmail}
          </p>
        )}
        {hmeError && (
          <div className="mt-3">
            <ErrorMessage>{hmeError}</ErrorMessage>
          </div>
        )}
      </div>
      {hmeEmail && (
        <div className="space-y-3">
          <form
            className={`space-y-3 ${
              isReservationFormDisabled ? 'opacity-70' : ''
            }`}
            onSubmit={onUseSubmit}
          >
            <div>
              <label htmlFor="label" className="hme-label">
                {copy.labelField}
              </label>
              <input
                id="label"
                placeholder={tabHost}
                required
                value={label || ''}
                onChange={(e) => setLabel(e.target.value)}
                className="hme-input"
                disabled={isReservationFormDisabled}
              />
            </div>
            <div>
              <label htmlFor="note" className="hme-label">
                {copy.noteField}
              </label>
              <textarea
                id="note"
                rows={2}
                className="hme-textarea"
                placeholder={copy.notePlaceholder}
                value={note || ''}
                onChange={(e) => setNote(e.target.value)}
                disabled={isReservationFormDisabled}
              ></textarea>
            </div>
            <LoadingButton
              loading={isUseSubmitting}
              disabled={isReservationFormDisabled}
            >
              {copy.useAddress}
            </LoadingButton>
            {reserveError && <ErrorMessage>{reserveError}</ErrorMessage>}
          </form>
          {reservedHme && <ReservationResult hme={reservedHme} />}
        </div>
      )}
    </TitledComponent>
  );
};

const HmeDetails = (props: {
  hme: HmeEmail;
  client: ICloudClient;
  activationCallback: () => void;
  deletionCallback: () => void;
  metadataUpdateCallback: (label: string, note: string) => void;
}) => {
  const { language, messages } = usePopupLanguage();
  const copy = messages.details;
  const [isActivateSubmitting, setIsActivateSubmitting] = useState(false);
  const [isDeleteSubmitting, setIsDeleteSubmitting] = useState(false);
  const [isConfirmingDelete, setIsConfirmingDelete] = useState(false);
  const [isEditing, setIsEditing] = useState(false);
  const [isSaveSubmitting, setIsSaveSubmitting] = useState(false);
  const [editLabel, setEditLabel] = useState(props.hme.label);
  const [editNote, setEditNote] = useState(props.hme.note || '');
  const [statusFeedback, setStatusFeedback] = useState<string>();
  const [error, setError] = useState<string>();
  const feedbackTimerRef = useRef<number | undefined>(undefined);

  useEffect(() => {
    return () => {
      if (feedbackTimerRef.current !== undefined) {
        window.clearTimeout(feedbackTimerRef.current);
      }
    };
  }, []);

  // Reset transient state when a different HME item is selected
  useEffect(() => {
    setError(undefined);
    setStatusFeedback(undefined);
    setIsActivateSubmitting(false);
    setIsDeleteSubmitting(false);
    setIsConfirmingDelete(false);
    setIsEditing(false);
    setIsSaveSubmitting(false);
    setEditLabel(props.hme.label);
    setEditNote(props.hme.note || '');
  }, [props.hme]);

  const showFeedback = (text: string) => {
    if (feedbackTimerRef.current !== undefined) {
      window.clearTimeout(feedbackTimerRef.current);
    }
    setStatusFeedback(text);
    feedbackTimerRef.current = window.setTimeout(() => {
      setStatusFeedback(undefined);
    }, 1800);
  };

  const onActivationClick = async () => {
    setError(undefined);
    setIsConfirmingDelete(false);
    setIsActivateSubmitting(true);
    try {
      const pms = new PremiumMailSettings(props.client);
      if (props.hme.isActive) {
        await pms.deactivateHme(props.hme.anonymousId);
      } else {
        await pms.reactivateHme(props.hme.anonymousId);
      }
      props.activationCallback();
    } catch (e) {
      setError(e.toString());
    } finally {
      setIsActivateSubmitting(false);
    }
  };

  const onDeletionClick = async () => {
    setError(undefined);
    setIsDeleteSubmitting(true);
    try {
      const pms = new PremiumMailSettings(props.client);
      await pms.deleteHme(props.hme.anonymousId);
      props.deletionCallback();
    } catch (e) {
      setError(e.toString());
    } finally {
      setIsDeleteSubmitting(false);
    }
  };

  const onMetadataSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const trimmedLabel = editLabel.trim();
    const trimmedNote = editNote.trim();
    if (!trimmedLabel) {
      return;
    }

    setError(undefined);
    setIsSaveSubmitting(true);
    try {
      const pms = new PremiumMailSettings(props.client);
      await pms.updateHmeMetadata(
        props.hme.anonymousId,
        trimmedLabel,
        trimmedNote || undefined
      );
      props.metadataUpdateCallback(trimmedLabel, trimmedNote);
      setIsEditing(false);
      showFeedback(copy.savedFeedback);
    } catch (e) {
      setError(e.toString());
    } finally {
      setIsSaveSubmitting(false);
    }
  };

  const onCopyClick = async () => {
    setError(undefined);
    try {
      await navigator.clipboard.writeText(props.hme.hme);
      showFeedback(copy.copiedFeedback);
    } catch {
      setError(copy.copyFailed);
    }
  };

  const onAutofillClick = async () => {
    setError(undefined);
    try {
      await sendMessageToTab(MessageType.Autofill, props.hme.hme);
      showFeedback(copy.filledFeedback);
    } catch (e) {
      setError(e.toString());
    }
  };

  const activationTitle = props.hme.isActive
    ? copy.deactivateTitle
    : copy.reactivateTitle;
  const activationLabel = props.hme.isActive
    ? copy.deactivateButton
    : copy.reactivateButton;

  return (
    <div className="hme-pane-enter space-y-2.5">
      <div className="hme-detail-email">
        <div className="flex items-center justify-between gap-2">
          <p className="hme-meta-label">{copy.emailAddress}</p>
          {!props.hme.isActive && (
            <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-red-600 bg-red-50 px-1.5 py-0.5 rounded-full">
              <FontAwesomeIcon icon={faBan} />
              {copy.inactiveTitle}
            </span>
          )}
        </div>
        <p title={props.hme.hme} className="hme-detail-email-value">
          {props.hme.hme}
        </p>
      </div>
      {isEditing ? (
        <form className="space-y-2" onSubmit={onMetadataSubmit}>
          <div>
            <label
              htmlFor="edit-hme-label"
              className="hme-meta-label block mb-1"
            >
              {copy.labelField}
            </label>
            <input
              id="edit-hme-label"
              className="hme-input"
              required
              value={editLabel}
              onChange={(e) => setEditLabel(e.target.value)}
              disabled={isSaveSubmitting}
            />
          </div>
          <div>
            <label
              htmlFor="edit-hme-note"
              className="hme-meta-label block mb-1"
            >
              {copy.note}
            </label>
            <textarea
              id="edit-hme-note"
              rows={2}
              className="hme-textarea"
              placeholder={copy.notePlaceholder}
              value={editNote}
              onChange={(e) => setEditNote(e.target.value)}
              disabled={isSaveSubmitting}
            />
          </div>
          <div className="grid grid-cols-2 gap-2">
            <LoadingButton
              className="hme-btn--sm"
              loading={isSaveSubmitting}
              disabled={isSaveSubmitting}
            >
              {copy.saveButton}
            </LoadingButton>
            <button
              type="button"
              className="hme-btn hme-btn--ghost hme-btn--block hme-btn--sm"
              disabled={isSaveSubmitting}
              onClick={() => {
                setIsEditing(false);
                setEditLabel(props.hme.label);
                setEditNote(props.hme.note || '');
                setError(undefined);
              }}
            >
              {copy.cancelButton}
            </button>
          </div>
        </form>
      ) : (
        <div className="space-y-2">
          <div>
            <p className="hme-meta-label">{copy.labelField}</p>
            <p title={props.hme.label} className="hme-meta-value font-medium">
              {props.hme.label}
            </p>
          </div>
          <div>
            <p className="hme-meta-label">{copy.forwardsTo}</p>
            <p title={props.hme.forwardToEmail} className="hme-meta-value">
              {props.hme.forwardToEmail}
            </p>
          </div>
          <div>
            <p className="hme-meta-label">{copy.createdAt}</p>
            <p className="hme-meta-value">
              {new Date(props.hme.createTimestamp).toLocaleString(language)}
            </p>
          </div>
          {props.hme.note && (
            <div>
              <p className="hme-meta-label">{copy.note}</p>
              <p title={props.hme.note} className="hme-meta-note">
                {props.hme.note}
              </p>
            </div>
          )}
        </div>
      )}
      {statusFeedback && (
        <div
          className="hme-callout hme-callout--success py-1.5 px-2.5 text-xs items-center"
          role="status"
        >
          <FontAwesomeIcon icon={faCheck} />
          <span>{statusFeedback}</span>
        </div>
      )}
      {error && <ErrorMessage>{error}</ErrorMessage>}
      {!isEditing && (
        <div className="space-y-2 pt-1">
          <div className="grid grid-cols-2 gap-1.5">
            <button
              title={copy.copyTitle}
              aria-label={copy.copyTitle}
              className="hme-btn hme-btn--soft hme-btn--block hme-btn--sm"
              onClick={onCopyClick}
              type="button"
            >
              <FontAwesomeIcon icon={faClipboard} />
              <span>{copy.copyButton}</span>
            </button>
            <button
              title={copy.autofillTitle}
              aria-label={copy.autofillTitle}
              className="hme-btn hme-btn--ghost hme-btn--block hme-btn--sm"
              onClick={onAutofillClick}
              type="button"
            >
              <FontAwesomeIcon icon={faCheck} />
              <span>{copy.autofillButton}</span>
            </button>
            <button
              title={copy.editTitle}
              aria-label={copy.editTitle}
              className="hme-btn hme-btn--ghost hme-btn--block hme-btn--sm"
              onClick={() => {
                setIsEditing(true);
                setIsConfirmingDelete(false);
                setError(undefined);
              }}
              type="button"
            >
              <FontAwesomeIcon icon={faPen} />
              <span>{copy.editButton}</span>
            </button>
            <LoadingButton
              title={activationTitle}
              aria-label={activationTitle}
              className="hme-btn--sm"
              variant={props.hme.isActive ? 'danger' : 'ghost'}
              onClick={onActivationClick}
              loading={isActivateSubmitting}
            >
              <FontAwesomeIcon icon={props.hme.isActive ? faBan : faRefresh} />
              <span>{activationLabel}</span>
            </LoadingButton>
          </div>
          {!props.hme.isActive &&
            (isConfirmingDelete ? (
              <div className="hme-confirm-box space-y-2" role="alert">
                <p>{copy.confirmDeletePrompt}</p>
                <div className="grid grid-cols-2 gap-1.5 w-full">
                  <LoadingButton
                    className="hme-btn--sm"
                    variant="danger"
                    onClick={onDeletionClick}
                    loading={isDeleteSubmitting}
                  >
                    {copy.confirmDeleteButton}
                  </LoadingButton>
                  <button
                    type="button"
                    className="hme-btn hme-btn--ghost hme-btn--block hme-btn--sm"
                    disabled={isDeleteSubmitting}
                    onClick={() => setIsConfirmingDelete(false)}
                  >
                    {copy.cancelButton}
                  </button>
                </div>
              </div>
            ) : (
              <button
                type="button"
                title={copy.deleteTitle}
                className="hme-btn hme-btn--danger hme-btn--block hme-btn--sm"
                onClick={() => setIsConfirmingDelete(true)}
              >
                <FontAwesomeIcon icon={faTrashAlt} />
                <span>{copy.deleteButton}</span>
              </button>
            ))}
        </div>
      )}
    </div>
  );
};

const searchHmeEmails = (
  searchPrompt: string,
  hmeEmails: HmeEmail[]
): HmeEmail[] | undefined => {
  if (!searchPrompt) {
    return undefined;
  }

  const searchEngine = new Fuse(hmeEmails, {
    keys: ['label', 'hme'],
    threshold: 0.4,
  });
  const searchResults = searchEngine.search(searchPrompt);
  return searchResults.map((result) => result.item);
};

const HmeManager = (props: {
  callback: TransitionCallback<AuthenticatedAndManagingAction>;
  client: ICloudClient;
  onClearClientState: () => void;
}) => {
  const { messages, headerRight } = usePopupLanguage();
  const copy = messages.manager;
  const [fetchedHmeEmails, setFetchedHmeEmails] = useState<HmeEmail[]>();
  const [hmeEmailsError, setHmeEmailsError] = useState<string>();
  const [isFetching, setIsFetching] = useState(true);
  const [selectedHmeIdx, setSelectedHmeIdx] = useState(0);
  const [searchPrompt, setSearchPrompt] = useState<string>();

  useEffect(() => {
    const fetchHmeList = async () => {
      setHmeEmailsError(undefined);
      setIsFetching(true);
      try {
        const pms = new PremiumMailSettings(props.client);
        const result = await pms.listHme();
        setFetchedHmeEmails(
          result.hmeEmails.sort((a, b) => b.createTimestamp - a.createTimestamp)
        );
      } catch (e) {
        setHmeEmailsError(e.toString());
      } finally {
        setIsFetching(false);
      }
    };

    fetchHmeList();
  }, [props.client]);

  const activationCallbackFactory = (hmeEmail: HmeEmail) => () => {
    const newHmeEmail = { ...hmeEmail, isActive: !hmeEmail.isActive };
    setFetchedHmeEmails((prevFetchedHmeEmails) =>
      prevFetchedHmeEmails?.map((item) =>
        isEqual(item, hmeEmail) ? newHmeEmail : item
      )
    );
  };

  const deletionCallbackFactory = (hmeEmail: HmeEmail) => () => {
    setFetchedHmeEmails((prevFetchedHmeEmails) =>
      prevFetchedHmeEmails?.filter((item) => !isEqual(item, hmeEmail))
    );
  };

  const metadataUpdateCallbackFactory =
    (hmeEmail: HmeEmail) => (label: string, note: string) => {
      const updatedHmeEmail = { ...hmeEmail, label, note };
      setFetchedHmeEmails((prevFetchedHmeEmails) =>
        prevFetchedHmeEmails?.map((item) =>
          item.anonymousId === hmeEmail.anonymousId ? updatedHmeEmail : item
        )
      );
    };

  const hmeListGrid = (fetchedHmeEmails: HmeEmail[]) => {
    const hmeEmails =
      searchHmeEmails(searchPrompt || '', fetchedHmeEmails) || fetchedHmeEmails;

    const clampedSelectedIdx =
      hmeEmails.length > 0
        ? Math.min(Math.max(selectedHmeIdx, 0), hmeEmails.length - 1)
        : -1;

    const selectedHmeEmail =
      clampedSelectedIdx >= 0 ? hmeEmails[clampedSelectedIdx] : undefined;

    const searchBox = (
      <div className="hme-search relative">
        <div className="hme-search-icon">
          <FontAwesomeIcon icon={faSearch} />
        </div>
        <input
          type="search"
          className="hme-input pl-8"
          placeholder={copy.searchPlaceholder}
          aria-label={copy.searchAriaLabel}
          onChange={(e) => {
            setSearchPrompt(e.target.value);
            setSelectedHmeIdx(0);
          }}
        />
      </div>
    );

    const labelList = (
      <div className="hme-list-items">
        {hmeEmails.map((hme, idx) => (
          <button
            key={hme.anonymousId}
            aria-current={clampedSelectedIdx === idx}
            type="button"
            title={
              hme.isActive ? hme.label : `${hme.label} (${copy.inactiveTitle})`
            }
            className={`hme-list-item ${
              idx === clampedSelectedIdx ? 'is-active' : ''
            }`}
            onClick={() => setSelectedHmeIdx(idx)}
          >
            {!hme.isActive && (
              <FontAwesomeIcon icon={faBan} className="hme-list-inactive" />
            )}
            <span className="hme-list-item-text">{hme.label}</span>
          </button>
        ))}
      </div>
    );

    const noSearchResult = (
      <div className="hme-empty wrap-break-word">
        {copy.noSearchMatches(searchPrompt || '')}
      </div>
    );

    return (
      <div className="hme-manager">
        <div className="hme-manager-list">
          {searchBox}
          {hmeEmails.length === 0 && searchPrompt ? noSearchResult : labelList}
        </div>
        <div className="hme-manager-detail">
          {selectedHmeEmail && (
            <HmeDetails
              key={selectedHmeEmail.anonymousId}
              client={props.client}
              hme={selectedHmeEmail}
              activationCallback={activationCallbackFactory(selectedHmeEmail)}
              deletionCallback={deletionCallbackFactory(selectedHmeEmail)}
              metadataUpdateCallback={metadataUpdateCallbackFactory(
                selectedHmeEmail
              )}
            />
          )}
        </div>
      </div>
    );
  };

  const emptyState = <div className="hme-empty">{copy.emptyState}</div>;

  const resolveMainChildComponent = (): ReactNode => {
    if (isFetching) {
      return <Spinner />;
    }

    if (hmeEmailsError) {
      return <ErrorMessage>{hmeEmailsError}</ErrorMessage>;
    }

    if (!fetchedHmeEmails || fetchedHmeEmails.length === 0) {
      return emptyState;
    }

    return hmeListGrid(fetchedHmeEmails);
  };

  const hasListGrid =
    !isFetching &&
    !hmeEmailsError &&
    Boolean(fetchedHmeEmails && fetchedHmeEmails.length > 0);

  return (
    <TitledComponent
      title="Hide My Email"
      subtitle={copy.subtitle}
      compactHeader
      headerRight={headerRight}
      flushContent={hasListGrid}
      footer={
        <div className="grid grid-cols-2 gap-2.5">
          <FooterButton
            onClick={() => props.callback('GENERATE')}
            icon={faPlus}
            label={copy.newAddress}
            className="w-full"
          />
          <SignOutButton {...props} />
        </div>
      }
    >
      {resolveMainChildComponent()}
    </TitledComponent>
  );
};

const constructClient = (clientState: Store['clientState']): ICloudClient => {
  if (clientState === undefined) {
    throw new Error('Cannot construct client when client state is undefined');
  }

  return new ICloudClient(clientState.setupUrl, clientState.webservices);
};

const requireClient = (client: ICloudClient | undefined): ICloudClient => {
  if (client === undefined) {
    throw new Error(
      'Cannot render authenticated view without an iCloud client'
    );
  }

  return client;
};

const transitionToNextStateElement = (
  state: PopupState,
  setState: Dispatch<PopupState>,
  client: ICloudClient | undefined,
  onClearClientState: () => void
): ReactElement => {
  switch (state) {
    case PopupState.SignedOut: {
      return <SignInInstructions />;
    }
    case PopupState.Authenticated: {
      const callback = (action: AuthenticatedAction) =>
        setState(STATE_MACHINE_TRANSITIONS[state][action]);
      return (
        <HmeGenerator
          callback={callback}
          client={requireClient(client)}
          onClearClientState={onClearClientState}
        />
      );
    }
    case PopupState.AuthenticatedAndManaging: {
      const callback = (action: AuthenticatedAndManagingAction) =>
        setState(STATE_MACHINE_TRANSITIONS[state][action]);
      return (
        <HmeManager
          callback={callback}
          client={requireClient(client)}
          onClearClientState={onClearClientState}
        />
      );
    }
    default: {
      const exhaustivenessCheck: never = state;
      throw new Error(`Unhandled PopupState case: ${exhaustivenessCheck}`);
    }
  }
};

const retrySession: Record<LanguageCode, string> = {
  'en-US': 'Couldn’t verify your iCloud session. Retry',
  de: 'iCloud-Sitzung konnte nicht geprüft werden. Erneut versuchen',
  'zh-CN': '无法验证 iCloud 会话。重试',
  'zh-TW': '無法驗證 iCloud 工作階段。重試',
  ja: 'iCloud セッションを確認できません。再試行',
  ko: 'iCloud 세션을 확인할 수 없습니다. 다시 시도',
  fr: 'Session iCloud impossible à vérifier. Réessayer',
  es: 'No se pudo verificar la sesión de iCloud. Reintentar',
};
const Popup = () => {
  const [savedLanguage, setLanguage, isLanguageLoading] =
    useBrowserStorageState('language', undefined);
  const language: LanguageCode = useMemo(
    () => resolveLanguage(savedLanguage),
    [savedLanguage]
  );

  useEffect(() => {
    document.documentElement.lang = language;
  }, [language]);

  const [state, setState, isStateLoading] = useBrowserStorageState(
    'popupState',
    PopupState.SignedOut
  );

  const [clientState, setClientState, isClientStateLoading] =
    useBrowserStorageState('clientState', undefined);
  const [clientAuthStateSynced, setClientAuthStateSynced] = useState(false);

  const [syncFailed, setSyncFailed] = useState(false);
  const client = useMemo(
    () => (clientState ? constructClient(clientState) : undefined),
    [clientState]
  );

  const clearClientState = React.useCallback(
    () => setClientState(undefined),
    [setClientState]
  );

  useEffect(() => {
    const syncClientAuthState = async () => {
      const result = (await browser.runtime.sendMessage({
        type: MessageType.SyncAuth,
        data: { deauthOnFailure: true } as SyncAuthRequestData,
      })) as SyncAuthResponseData | undefined;

      if (!result || (result.authenticated && !result.clientState))
        throw new Error('Incomplete session check');
      if (result.authenticated && result.clientState) {
        setClientState(result.clientState);
        setState((prevState) =>
          prevState === PopupState.SignedOut
            ? PopupState.Authenticated
            : prevState
        );
      } else {
        setState(PopupState.SignedOut);
        setClientState(undefined);
        performDeauthSideEffects(language);
      }

      setClientAuthStateSynced(true);
    };

    if (!isClientStateLoading && !isLanguageLoading && !clientAuthStateSynced) {
      if (!syncFailed) syncClientAuthState().catch(() => setSyncFailed(true));
    }
  }, [
    setState,
    setClientState,
    clientAuthStateSynced,
    syncFailed,
    isClientStateLoading,
    isLanguageLoading,
    language,
  ]);

  const isLoading =
    isLanguageLoading ||
    isStateLoading ||
    !clientAuthStateSynced ||
    (state !== PopupState.SignedOut && client === undefined);

  const languageContextValue = useMemo(
    () => ({ language, setLanguage }),
    [language, setLanguage]
  );

  return (
    <LanguageContext.Provider value={languageContextValue}>
      <div className="hme-app w-full p-3">
        {syncFailed ? (
          <button
            className="hme-btn hme-btn--ghost"
            onClick={() => setSyncFailed(false)}
          >
            {retrySession[language]}
          </button>
        ) : isLoading ? (
          <Spinner />
        ) : (
          transitionToNextStateElement(
            state,
            setState,
            client,
            clearClientState
          )
        )}
      </div>
    </LanguageContext.Provider>
  );
};

export default Popup;
