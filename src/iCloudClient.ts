export class UnsuccessfulRequestError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }
}

type ServiceName = 'premiummailsettings';

export const DEFAULT_SETUP_URL = 'https://setup.icloud.com/setup/ws/1';
export const CN_SETUP_URL = 'https://setup.icloud.com.cn/setup/ws/1';
export const SETUP_URLS = [DEFAULT_SETUP_URL, CN_SETUP_URL] as const;

class ICloudClient {
  constructor(
    readonly setupUrl: string,
    public webservices?: Record<ServiceName, { url: string; status: string }>
  ) {}

  public async request(
    method: 'GET' | 'POST',
    url: string,
    options: {
      signal?: AbortSignal;
      headers?: Record<string, string>;
      data?: Record<string, unknown>;
    } = {}
  ): Promise<unknown> {
    const { headers = {}, data = undefined } = options;

    const response = await fetch(url, {
      method,
      headers,
      credentials: 'include',
      signal: options.signal,
      body: data !== undefined ? JSON.stringify(data) : undefined,
    });

    if (!response.ok) {
      throw new UnsuccessfulRequestError(
        `Request to ${method} ${url} failed with status code ${response.status}`,
        response.status
      );
    }

    return await response.json();
  }

  public webserviceUrl(serviceName: ServiceName): string {
    if (this.webservices === undefined) {
      throw new Error('webservices have not been initialised');
    }
    return this.webservices[serviceName].url;
  }

  public async isAuthenticated(): Promise<boolean> {
    try {
      await this.validateToken();
      return true;
    } catch (error) {
      if (
        error instanceof UnsuccessfulRequestError &&
        [401, 421].includes(error.status)
      )
        return false;
      throw error;
    }
  }

  public async validateToken(): Promise<void> {
    const { webservices } = (await this.request(
      'POST',
      `${this.setupUrl}/validate`,
      { signal: AbortSignal.timeout(8000) }
    )) as {
      webservices: ICloudClient['webservices'];
    };

    if (!webservices?.premiummailsettings?.url)
      throw new Error('Incomplete iCloud validation response');
    this.webservices = webservices;
  }

  public async signOut(
    options: { trust: boolean } = { trust: false }
  ): Promise<void> {
    const { trust } = options;
    await this.request('POST', `${this.setupUrl}/logout`, {
      data: {
        trustBrowsers: trust,
        allBrowsers: trust,
      },
    }).catch(console.debug);
  }
}

export type HmeEmail = {
  origin: 'ON_DEMAND' | 'SAFARI';
  anonymousId: string;
  domain: string;
  forwardToEmail: string;
  hme: string;
  isActive: boolean;
  label: string;
  note: string;
  createTimestamp: number;
  recipientMailId: string;
};

export type ListHmeResult = {
  hmeEmails: HmeEmail[];
  selectedForwardTo: string;
  forwardToEmails: string[];
};

type PremiumMailSettingsResponse<T = unknown> = {
  success: boolean;
  result: T;
  error?: {
    errorMessage: string;
  };
};

export class GenerateHmeException extends Error {}
export class ReserveHmeException extends Error {}
export class UpdateHmeMetadataException extends Error {}
export class DeactivateHmeException extends Error {}
export class ReactivateHmeException extends Error {}
export class DeleteHmeException extends Error {}
export class UpdateFwdToHmeException extends Error {}

export class PremiumMailSettings {
  private readonly baseUrl: string;
  private readonly v2BaseUrl: string;
  constructor(readonly client: ICloudClient) {
    this.baseUrl = `${client.webserviceUrl('premiummailsettings')}/v1`;
    this.v2BaseUrl = `${client.webserviceUrl('premiummailsettings')}/v2`;
  }

  async listHme(): Promise<ListHmeResult> {
    const { result } = (await this.client.request(
      'GET',
      `${this.v2BaseUrl}/hme/list`
    )) as PremiumMailSettingsResponse<ListHmeResult>;
    return result;
  }

  async generateHme(): Promise<string> {
    const response = (await this.client.request(
      'POST',
      `${this.baseUrl}/hme/generate`
    )) as PremiumMailSettingsResponse<{ hme: string }>;

    if (!response.success) {
      throw new GenerateHmeException(response.error?.errorMessage);
    }

    return response.result.hme;
  }

  async reserveHme(
    hme: string,
    label: string,
    note:
      | string
      | undefined = 'Generated through the iCloud Hide My Email browser extension'
  ): Promise<HmeEmail> {
    const response = (await this.client.request(
      'POST',
      `${this.baseUrl}/hme/reserve`,
      { data: { hme, label, note } }
    )) as PremiumMailSettingsResponse<{ hme: HmeEmail }>;

    if (!response.success) {
      throw new ReserveHmeException(response.error?.errorMessage);
    }

    return response.result.hme;
  }

  async updateHmeMetadata(
    anonymousId: string,
    label: string,
    note?: string
  ): Promise<void> {
    const response = (await this.client.request(
      'POST',
      `${this.baseUrl}/hme/updateMetaData`,
      { data: { anonymousId, label, note } }
    )) as PremiumMailSettingsResponse;

    if (!response.success) {
      throw new UpdateHmeMetadataException(
        response.error?.errorMessage || 'Failed to update HME metadata'
      );
    }
  }

  async deactivateHme(anonymousId: string): Promise<void> {
    const response = (await this.client.request(
      'POST',
      `${this.baseUrl}/hme/deactivate`,
      { data: { anonymousId } }
    )) as PremiumMailSettingsResponse;

    if (!response.success) {
      throw new DeactivateHmeException(
        response.error?.errorMessage || 'Failed to deactivate HME'
      );
    }
  }

  async reactivateHme(anonymousId: string): Promise<void> {
    const response = (await this.client.request(
      'POST',
      `${this.baseUrl}/hme/reactivate`,
      { data: { anonymousId } }
    )) as PremiumMailSettingsResponse;

    if (!response.success) {
      throw new ReactivateHmeException(
        response.error?.errorMessage || 'Failed to reactivate HME'
      );
    }
  }

  async deleteHme(anonymousId: string): Promise<void> {
    const response = (await this.client.request(
      'POST',
      `${this.baseUrl}/hme/delete`,
      { data: { anonymousId } }
    )) as PremiumMailSettingsResponse;

    if (!response.success) {
      throw new DeleteHmeException(
        response.error?.errorMessage || 'Failed to delete HME'
      );
    }
  }

  async updateForwardToHme(forwardToEmail: string): Promise<void> {
    const response = (await this.client.request(
      'POST',
      `${this.baseUrl}/hme/updateForwardTo`,
      { data: { forwardToEmail } }
    )) as PremiumMailSettingsResponse;

    if (!response.success) {
      throw new UpdateFwdToHmeException(
        response.error?.errorMessage || 'Failed to update the Forward To email.'
      );
    }
  }
}

export async function authenticateWithExistingCookies(
  preferredSetupUrl?: string
): Promise<ICloudClient | undefined> {
  const setupUrls = [
    ...new Set(
      [preferredSetupUrl, ...SETUP_URLS].filter(
        (setupUrl): setupUrl is string => Boolean(setupUrl)
      )
    ),
  ];

  let lastError: Error | undefined;
  for (const setupUrl of setupUrls) {
    const client = new ICloudClient(setupUrl);
    try {
      if (await client.isAuthenticated()) return client;
    } catch (error) {
      lastError = error instanceof Error ? error : new Error(String(error));
    }
  }

  if (lastError) throw lastError;
  return undefined;
}

export default ICloudClient;
