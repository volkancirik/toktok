# Safety problems

TokTok can type into your terminals, so please report a safety problem in private.

1. Open the [Security page](https://github.com/volkancirik/toktok/security/advisories/new) of this repository.
2. Tell us what an attacker can do, and the steps to do it.

Do not open a public issue for it. We will answer as soon as we can.

The [safety rules](docs/guide.md#safety) tell what TokTok does and does not protect. One known limit: the TokTok page on a phone in your Wi-Fi is not encrypted. The iPhone app in `ios/` uses TLS for the same connection, with the own certificate of TokTok ([docs/ios.md](docs/ios.md#pairing)).
