# Sign-in with the company directory (LDAP)

People sign in with their SOE ID and password. The password is checked against the directory and is never stored or logged.

## Set it up

Fill in these lines in `.env`, then restart the app. If another app of your team already signs in with the same directory, the same values work here. The names start with `RUNBOOK_`.

| Setting | What to enter |
|---|---|
| `RUNBOOK_AUTH_MODE` | `ldap` |
| `RUNBOOK_LDAP_URL` | `ldaps://server:636` |
| `RUNBOOK_LDAP_BASE_DN` | Where people are searched, such as `DC=example,DC=com` |
| `RUNBOOK_LDAP_SERVICE_DN`, `RUNBOOK_LDAP_SERVICE_PASSWORD` | Way 1, recommended: the service account that looks people up |
| `RUNBOOK_LDAP_DOMAIN_SUFFIX` | Way 2, without a service account: people sign in as `id@this-domain` |
| `RUNBOOK_CA_FILE` | The company certificate file, if the server certificate is not trusted |
| `RUNBOOK_ADMINS` | Your own SOE ID, so that there is an administrator on the first day |

If a setting is missing, the sign-in page names it.

## Levels

| Level | May do |
|---|---|
| Reader | Look at everything, and write updates in a runbook |
| Editor | Also make, run, sign off and close runbooks, and upload documents |
| Administrator | Also change the settings, the service list and people's levels, and see the Usage page |

The level is decided in this order:

1. `RUNBOOK_ADMINS`
2. The level an administrator chose under Settings, People
3. The directory groups in `RUNBOOK_SSO_ADMIN_GROUPS`, `RUNBOOK_SSO_EDITOR_GROUPS` and `RUNBOOK_SSO_READER_GROUPS`
4. `RUNBOOK_SSO_DEFAULT_ROLE`

A new level counts from the next sign-in.

## Try it without the directory

This works only on your own computer. The app refuses to start with test people when others can connect.

```
RUNBOOK_LDAP_MOCK_USERS=ann:a-test-password:admin:Ann Test,bob:another-one:reader:Bob Test
```

## When it does not work

The server window shows a line for each failed sign-in, with the reason.

| On the sign-in page | Usual reason |
|---|---|
| Invalid user ID or password | Wrong password, a locked account, or the person is outside the base DN. The server window says which |
| The directory server could not be trusted | Set `RUNBOOK_CA_FILE` to the company certificate file |
| The directory server could not be reached | Wrong address or port, no VPN, or a firewall |
| The directory search failed | Wrong `RUNBOOK_LDAP_BASE_DN` |
| Too many wrong passwords | Five wrong passwords. Wait 10 minutes |
