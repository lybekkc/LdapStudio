# Security and Disclaimer

## ⚠️ Status

LDAP Studio is a **hobby project under development**. It is:

- **Not security-audited** — the code has not been reviewed by a third party
- **Not production-tested** — no formal QA or load testing
- **Not guaranteed to be correct** — errors may occur in any operation, especially write operations

---

## Disclaimer

> The software is provided "as is" without any form of warranty, either
> expressed or implied. The authors disclaim any responsibility for
> **data loss, unintended directory changes, security breaches or other damages**
> arising from the use of this tool.

This is in accordance with the [MIT License](LICENSE) under which the project is released.

---

## Recommendations Before Use in Production

1. **Test in a test environment first** — set up a copy or a test tree and verify that
   all features behave as expected

2. **Use read-only mode** — mark the connection profile as read-only in
   the connection dialog; unlock temporarily only when actively making changes

3. **Take a backup** — export your directory as LDIF before making major changes
   (the `⬇ LDIF` button in the toolbar)

4. **Verify changes** — check that changes are correct afterwards

5. **Profile passwords are stored in the OS credential store** (macOS Keychain,
   Windows Credential Manager, Linux Secret Service such as GNOME Keyring / KWallet).
   Other profile settings are stored in Tauri's app data folder (`profiles.json`).
   If no credential store is available (e.g. a headless Linux session), the password
   falls back to `profiles.json` in plain text — avoid saving passwords on such machines

---

## Known Limitations

- No support for LDAP transactions (all changes are immediate and irreversible)
- No undo functionality
- Binary attributes (e.g. `jpegPhoto`, `userCertificate`) may be displayed incorrectly
- Very large directories (>100,000 entries) have not been load-tested
- modrdn/moddn (renaming/moving entries) is not implemented

---

## Report Security Bugs

If you discover a security vulnerability, report it as a **GitHub Issue** with
the label `security`. Do not include details about the vulnerability in public issues
— use GitHub Security Advisories for sensitive findings.
