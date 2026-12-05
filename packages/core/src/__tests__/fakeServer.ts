import axios, { AxiosError, type AxiosInstance, type InternalAxiosRequestConfig } from 'axios';

export interface RecordedRequest {
  method: string;
  url: string;
  authorization: string;
  body: unknown;
}

export type Handler = (request: RecordedRequest) => { status: number; data?: unknown } | 'networkError';

/** An axios instance whose requests are answered by `handler` instead of the network. */
export function fakeHttp(handler: Handler): { http: AxiosInstance; requests: RecordedRequest[] } {
  const requests: RecordedRequest[] = [];
  const http = axios.create({
    adapter: async (config: InternalAxiosRequestConfig) => {
      const request: RecordedRequest = {
        method: (config.method ?? 'get').toUpperCase(),
        url: config.url ?? '',
        authorization: String(config.headers.get('Authorization') ?? ''),
        body: typeof config.data === 'string' ? JSON.parse(config.data) : config.data,
      };
      requests.push(request);
      const result = handler(request);
      if (result === 'networkError') {
        throw new AxiosError('Network Error', AxiosError.ERR_NETWORK, config);
      }
      const response = {
        status: result.status,
        statusText: '',
        data: result.data,
        headers: {},
        config,
      };
      if (result.status >= 200 && result.status < 300) return response;
      throw new AxiosError(`Request failed with status code ${result.status}`, undefined, config, null, response);
    },
  });
  return { http, requests };
}

export const PUBLIC_INFO = { Id: 'server-1', ServerName: 'Living Room', Version: '10.11.0' };
export const USER = { Id: 'user-1', Name: 'jordan', Policy: { IsAdministrator: true } };
