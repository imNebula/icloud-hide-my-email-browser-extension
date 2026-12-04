import test from 'node:test';
import assert from 'node:assert/strict';
import ICloudClient, {
  CN_SETUP_URL,
  DEFAULT_SETUP_URL,
  DeactivateHmeException,
  DeleteHmeException,
  PremiumMailSettings,
  ReactivateHmeException,
  UnsuccessfulRequestError,
  UpdateFwdToHmeException,
  UpdateHmeMetadataException,
  authenticateWithExistingCookies,
} from '../src/iCloudClient';

const mockJsonResponse = (body: unknown, ok = true, status = 200): Response =>
  ({
    ok,
    status,
    json: async () => body,
  } as Response);

const withMockFetch = async (
  handler: typeof fetch,
  fn: () => Promise<void>
): Promise<void> => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = handler;
  try {
    await fn();
  } finally {
    globalThis.fetch = originalFetch;
  }
};

test('ICloudClient throws UnsuccessfulRequestError on non-OK HTTP responses', async () => {
  await withMockFetch(
    async () => mockJsonResponse({}, false, 401),
    async () => {
      const client = new ICloudClient(DEFAULT_SETUP_URL);
      await assert.rejects(
        () => client.request('POST', `${DEFAULT_SETUP_URL}/validate`),
        UnsuccessfulRequestError
      );
    }
  );
});

test('ICloudClient.webserviceUrl throws before webservices are initialized', () => {
  const client = new ICloudClient(DEFAULT_SETUP_URL);
  assert.throws(() => client.webserviceUrl('premiummailsettings'));
});

test('PremiumMailSettings propagates server error messages for mutating operations', async () => {
  const client = new ICloudClient(DEFAULT_SETUP_URL, {
    premiummailsettings: {
      url: 'https://p01-maildomainws.icloud.com',
      status: 'active',
    },
  });
  const pms = new PremiumMailSettings(client);

  await withMockFetch(
    async () =>
      mockJsonResponse({
        success: false,
        result: null,
        error: { errorMessage: 'Rate limit exceeded' },
      }),
    async () => {
      await assert.rejects(
        () => pms.updateHmeMetadata('id-1', 'Example', 'Note'),
        (err: unknown) =>
          err instanceof UpdateHmeMetadataException &&
          err.message === 'Rate limit exceeded'
      );
      await assert.rejects(
        () => pms.deactivateHme('id-1'),
        (err: unknown) =>
          err instanceof DeactivateHmeException &&
          err.message === 'Rate limit exceeded'
      );
      await assert.rejects(
        () => pms.reactivateHme('id-1'),
        (err: unknown) =>
          err instanceof ReactivateHmeException &&
          err.message === 'Rate limit exceeded'
      );
      await assert.rejects(
        () => pms.deleteHme('id-1'),
        (err: unknown) =>
          err instanceof DeleteHmeException &&
          err.message === 'Rate limit exceeded'
      );
      await assert.rejects(
        () => pms.updateForwardToHme('user@icloud.com'),
        (err: unknown) =>
          err instanceof UpdateFwdToHmeException &&
          err.message === 'Rate limit exceeded'
      );
    }
  );
});

test('authenticateWithExistingCookies falls back from global to CN setup URL', async () => {
  const attemptedUrls: string[] = [];

  await withMockFetch(
    async (input) => {
      const url = String(input);
      attemptedUrls.push(url);
      if (url.startsWith(CN_SETUP_URL)) {
        return mockJsonResponse({
          webservices: {
            premiummailsettings: {
              url: 'https://p201-maildomainws.icloud.com.cn',
              status: 'active',
            },
          },
        });
      }
      return mockJsonResponse({}, false, 421);
    },
    async () => {
      const client = await authenticateWithExistingCookies();
      assert.ok(client);
      assert.equal(client.setupUrl, CN_SETUP_URL);
      assert.deepEqual(attemptedUrls, [
        `${DEFAULT_SETUP_URL}/validate`,
        `${CN_SETUP_URL}/validate`,
      ]);
    }
  );
});

test('a service outage plus a rejected regional fallback is inconclusive', async () => {
  await withMockFetch(
    async (input) =>
      mockJsonResponse(
        {},
        false,
        String(input).startsWith(DEFAULT_SETUP_URL) ? 503 : 401
      ),
    async () => {
      await assert.rejects(
        authenticateWithExistingCookies(),
        UnsuccessfulRequestError
      );
    }
  );
});

test('rejected sessions on both endpoints resolve as signed out', async () => {
  await withMockFetch(
    async () => mockJsonResponse({}, false, 401),
    async () => {
      assert.equal(await authenticateWithExistingCookies(), undefined);
    }
  );
});

test('an incomplete successful validation preserves uncertainty', async () => {
  await withMockFetch(
    async () => mockJsonResponse({}),
    async () => {
      await assert.rejects(authenticateWithExistingCookies(), /Incomplete/);
    }
  );
});
