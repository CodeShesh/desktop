# Security policy

## Reporting a vulnerability

Report a vulnerability privately, through GitHub's private vulnerability reporting: open the **Security** tab of this repository and choose **Report a vulnerability**. Only the maintainers can read the report.

Do not open a public issue, pull request or discussion about a vulnerability that is not fixed yet.

Please include:

- the app version (Settings, at the bottom) and the Windows version;
- what an attacker needs, what they get, and the steps to reproduce it;
- any proof of concept, logs or screenshots.

We answer as soon as we can, keep you updated while we work on a fix, and credit you in the release notes if you want us to.

## Supported versions

Only the latest released version gets security fixes. The app checks for updates at startup and every four hours. It announces a new version unless the user has turned update notices off in Settings, and installs it only once the user accepts it. When the installed version is below the minimum version the server supports, the update is required whatever that setting says: the user can postpone it up to three times, and after that the app cannot be used until it is updated. The three postponements count per required version, so they start again when the server requires a newer one.

## Scope

This repository holds the Code Shesh desktop app. A vulnerability in the Code Shesh website or server can be reported the same way.

For anything that is not a security problem, see the support link in [README.md](README.md).
