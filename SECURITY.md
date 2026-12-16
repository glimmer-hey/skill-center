# Security Policy

Skill Center manages local skill files, so we take its write boundaries seriously.

- All HTTP endpoints are loopback-only and reject cross-origin or forwarded requests.
- Skill file writes are restricted to registry-provided writable roots; deletes move whole skill directories to the system Trash.
- The bundled open-pstack pack is copied from inside this plugin; update downloads verify npm integrity digests and stage changes before atomic apply.
- Third-party market sources are cached by shallow clone and copied into the user skill directory on demand; their content is not reviewed, not executed, and not endorsed by this plugin.
- No secret or token is ever stored by this plugin. The optional open-pstack background update uses the user's existing Harness session/model configuration.

Please report vulnerabilities privately through GitHub Security Advisories instead of public issues.
