// Small functions and fixed lists that many files use.

/** Stops the request. The message is shown to the person, so write it for them. */
export const fail = (status, message) => {
  throw Object.assign(new Error(message), { status });
};
/** A trimmed string, never longer than max. Anything that is not a string becomes ''. */
export const str = (value, max = 4000) => (typeof value === 'string' ? value.trim().slice(0, max) : '');
export const list = (value) => (Array.isArray(value) ? value : []);
/** Adds a line to the activity record of a runbook. */
export const log = (rb, by, text) => rb.log.push({ at: now(), by, text });
export const now = () => new Date().toISOString();
export const oneOf = (value, allowed, what) =>
  allowed.includes(value) ? value : fail(400, `Unknown ${what}: ${str(value, 40)}`);

/** Checks a change number. Empty is allowed, because it is often added later. */
export const changeNumber = (value) => {
  const text = str(value, 40).toUpperCase();
  return !text || /^CHG\d{5,}$/.test(text) ? text : fail(400, 'A change number looks like CHG0012345.');
};
export const dateOrEmpty = (value) => (/^\d{4}-\d\d-\d\d$/.test(value || '') ? value : '');
export const dateTimeOrEmpty = (value) => (/^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(value || '') ? value : '');

export const ENVS = ['DEV', 'UAT', 'PROD', 'COB'];
export const STEP_STATUS = {
  todo: 'Not started',
  doing: 'In progress',
  done: 'Done',
  failed: 'Failed',
  skipped: 'Skipped',
  na: 'Not needed',
};
export const DEPLOY_STATUS = {
  none: 'Not deployed',
  running: 'Deploying',
  success: 'Successful',
  issues: 'Successful with issues',
  failed: 'Failed',
  'rolled-back': 'Rolled back',
};
export const NOT_DEPLOYED = { build: '', status: 'none', by: '', at: '', note: '' };
export const RUNBOOK_STATUS = {
  preparing: 'Preparing',
  deploying: 'Deploying',
  waiting: 'Waiting for updates',
  closed: 'Closed',
};
export const SIGN_STATUS = { pending: 'Waiting', approved: 'Approved', rejected: 'Rejected', na: 'Not needed' };
export const OUTCOME = {
  success: 'Successful',
  issues: 'Successful with issues',
  'rolled-back': 'Rolled back',
  failed: 'Failed',
  cancelled: 'Cancelled',
};
export const GOOD = ['success', 'issues'];
export const FINISHED = ['done', 'skipped', 'na'];
