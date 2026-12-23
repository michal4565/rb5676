// Reads JSON from Jira or Confluence, and turns every failure into a message that says what to do.
export class SourceError extends Error {
  constructor(message, status = 502) {
    super(message);
    this.status = status;
  }
}

export async function getJson(source, conf, pathAndQuery) {
  if (!conf.base || !conf.token)
    throw new SourceError(
      `${source} is not set up. Add its address and token to the .env file, or paste the curl output instead.`,
      400,
    );
  const auth =
    conf.auth === 'basic'
      ? `Basic ${Buffer.from(`${conf.email}:${conf.token}`).toString('base64')}`
      : `Bearer ${conf.token}`;
  let res;
  try {
    // Redirects are refused so the token is never sent to another address.
    res = await fetch(conf.base + pathAndQuery, {
      headers: { Authorization: auth, Accept: 'application/json' },
      redirect: 'manual',
      signal: AbortSignal.timeout(20000),
    });
  } catch (e) {
    const code = e.cause?.code || e.name;
    const hint = /CERT|SELF_SIGNED|ISSUER/.test(code)
      ? ' The company certificate is not trusted: set RUNBOOK_CA_FILE in the .env file.'
      : /ENOTFOUND|ECONN|Timeout|UND_ERR/.test(code)
        ? ' Check the VPN, the address and the proxy settings.'
        : '';
    throw new SourceError(`Could not reach ${source} (${code}).${hint}`);
  }
  if (res.status >= 300 && res.status < 400)
    throw new SourceError(
      `${source} sent a redirect, usually to a sign-in page. Check the address and that the token is still valid.`,
    );
  if (res.status === 401)
    throw new SourceError(
      `${source} did not accept the sign-in (401). Check the token${conf.auth === 'basic' ? ' and the e-mail' : ''} in the .env file, or create a new token.`,
      401,
    );
  if (res.status === 403) throw new SourceError(`Your account may not read this in ${source} (403).`);
  if (res.status === 404)
    throw new SourceError(`${source} could not find it, or your account may not see it (404).`, 404);
  if (!res.ok) throw new SourceError(`${source} answered with an error (${res.status}).`);
  try {
    return await res.json();
  } catch {
    throw new SourceError(`${source} did not answer with JSON. The address may be a sign-in page.`);
  }
}
