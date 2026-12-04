import type { DeclarativeNetRequest } from 'webextension-polyfill';

export function makeRequestRules(
  initiator: string
): DeclarativeNetRequest.Rule[] {
  return ['icloud.com', 'icloud.com.cn'].map((domain, index) => {
    const host = domain.replace(/\./g, '\\.');
    const setup = 'setup\\.' + host + '/setup/ws/[0-9]+/(validate|logout)';
    const mail = '[a-z0-9-]+\\.' + host + '(:443)?/v[12]/hme/[a-zA-Z]+';
    return {
      id: index + 1,
      priority: 1,
      condition: {
        initiatorDomains: [initiator],
        resourceTypes: ['xmlhttprequest'],
        regexFilter: '^https://(' + setup + '|' + mail + ')([?].*)?$',
      },
      action: {
        type: 'modifyHeaders',
        requestHeaders: [
          {
            header: 'Origin',
            operation: 'set',
            value: 'https://www.' + domain,
          },
          {
            header: 'Referer',
            operation: 'set',
            value: 'https://www.' + domain + '/',
          },
        ],
      },
    };
  });
}
