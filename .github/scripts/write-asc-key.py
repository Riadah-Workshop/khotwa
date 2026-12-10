"""Write the App Store Connect API key (.p8) to a file for xcodebuild.

The key arrives in the environment variable KEY (a GitHub secret). People paste
it in different shapes, mostly from a phone, so this accepts the common ones:

  1. the .p8 file as it is (with its BEGIN and END lines)
  2. the same text with the line breaks turned into spaces
  3. that text in base64
  4. only the long text between the BEGIN and END lines

It always writes a clean PEM file, and on failure it prints only lengths and
yes/no facts about the value, never any part of the key itself.

Usage: python3 write-asc-key.py <output file>
"""
import base64
import binascii
import os
import re
import sys

PEM_RE = re.compile(r"BEGIN PRIVATE KEY-*(.*?)-*END PRIVATE KEY", re.S)
B64_RE = re.compile(r"^[A-Za-z0-9+/=_-]+$")


def squeeze(text):
    return re.sub(r"\s+", "", text)


def der_from_body(body):
    """Decode a base64 body (standard or url-safe) and require one whole ASN.1 sequence."""
    body = squeeze(body).replace("-", "+").replace("_", "/")
    body += "=" * (-len(body) % 4)
    try:
        der = base64.b64decode(body, validate=True)
    except (binascii.Error, ValueError):
        return None
    return der if is_whole_sequence(der) else None


def is_whole_sequence(der):
    """True when der is exactly one ASN.1 SEQUENCE, so a key cut short is refused."""
    if len(der) < 64 or der[0] != 0x30:
        return False
    if der[1] < 0x80:
        header, size = 2, der[1]
    else:
        count = der[1] & 0x7F
        if count == 0 or count > 4 or len(der) < 2 + count:
            return False
        header, size = 2 + count, int.from_bytes(der[2:2 + count], "big")
    return header + size == len(der)


def der_from_value(value):
    match = PEM_RE.search(value)
    if match:
        return der_from_body(match.group(1))
    compact = squeeze(value)
    if not compact or not B64_RE.match(compact):
        return None
    padded = compact.replace("-", "+").replace("_", "/")
    padded += "=" * (-len(padded) % 4)
    try:
        decoded = base64.b64decode(padded, validate=True)
    except (binascii.Error, ValueError):
        return None
    # base64 of the whole .p8 file
    try:
        text = decoded.decode("ascii")
    except UnicodeDecodeError:
        text = ""
    if "BEGIN PRIVATE KEY" in text:
        return der_from_value(text)
    # only the body between the BEGIN and END lines
    return der_from_body(compact)


def main():
    out = sys.argv[1]
    raw = os.environ.get("KEY", "")
    value = raw.replace("\r", "").strip()
    if len(value) > 1 and value[0] == value[-1] and value[0] in "\"'":
        value = value[1:-1].strip()

    der = der_from_value(value)
    if der is None:
        compact = squeeze(value)
        print(
            "::error::APP_STORE_CONNECT_KEY is not an App Store Connect .p8 key. "
            "Paste the whole text of the AuthKey_XXXXXXXXXX.p8 file, from the line "
            "that starts with -----BEGIN to the line that starts with -----END."
        )
        print("What the secret looks like (no key text is shown):")
        print("  characters: %d, lines: %d" % (len(value), len(value.split("\n")) if value else 0))
        print("  has a BEGIN line: %s, has an END line: %s" % (
            "BEGIN PRIVATE KEY" in value, "END PRIVATE KEY" in value))
        print("  only base64 characters once spaces are removed: %s" % bool(compact and B64_RE.match(compact)))
        print("  a real key is about 250 to 260 characters on 4 to 5 lines")
        sys.exit(1)

    body = base64.b64encode(der).decode("ascii")
    lines = [body[i:i + 64] for i in range(0, len(body), 64)]
    pem = "-----BEGIN PRIVATE KEY-----\n" + "\n".join(lines) + "\n-----END PRIVATE KEY-----\n"
    fd = os.open(out, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
    with os.fdopen(fd, "w") as handle:
        handle.write(pem)
    print("The App Store Connect key is stored for this run (%d bytes of key data)." % len(der))


main()
