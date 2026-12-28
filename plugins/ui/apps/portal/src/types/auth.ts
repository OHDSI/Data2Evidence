export interface LoginRequest {
  scopes: string[];
  extraQueryParameters: { [q: string]: any };
}

export interface AccessTokenPayload {
  sub?: string;
  thirdPartyToken?: string;
  name?: string;
}
