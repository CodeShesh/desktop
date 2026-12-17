"use strict";

const S = require("../ui/password-strength.js");

let failures = 0;

function check(name, cond, detail) {
  if (!cond) {
    failures++;
    console.error(`  FAIL  ${name}${detail ? " — " + detail : ""}`);
  }
  return cond;
}

function describe(pw) {
  const r = S.scorePassword(pw);
  return `score=${r.score} warning=${r.warning}`;
}

console.log("Password strength scoring");
console.log(`  common-password list: ${S.COMMON_COUNT} entries`);

for (const empty of ["", null, undefined, 42]) {
  const r = S.scorePassword(empty);
  check(
    `an empty or non-string input scores 0 (${JSON.stringify(empty)})`,
    r.score === 0 && r.warning === null,
    describe(empty)
  );
}

const COMMON_CASES = [
  "password",
  "PASSWORD",
  "Password",
  "letmein",
  "iloveyou",
  "monkey",
  "trustno1",
  "welcome",
  "admin",
  "dragon",
  "sunshine",
  "passw0rd",
  "password123",
  "qwerty123",
  "monkey2024",
  "letmein!",
  "Password1",
];

for (const pw of COMMON_CASES) {
  const r = S.scorePassword(pw);
  check(
    `"${pw}" is flagged as a common password`,
    r.score === 1 && r.warning === "common",
    describe(pw)
  );
}

const SEQUENCE_CASES = [
  "12345678",
  "87654321",
  "abcdefgh",
  "hgfedcba",
  "qwertyuiop",
  "poiuytrewq",
  "asdfghjkl",
  "zxcvbnm",
  "1234567890",
];

for (const pw of SEQUENCE_CASES) {
  const r = S.scorePassword(pw);
  check(
    `"${pw}" is flagged as a sequence`,
    r.score === 1 && (r.warning === "sequence" || r.warning === "common"),
    describe(pw)
  );
}

{
  const pw = "qwertyuiop";
  check(
    "a ten-character keyboard walk is still weak",
    S.scorePassword(pw).score === 1,
    describe(pw)
  );
}

const REPEAT_CASES = ["aaaaaaaa", "11111111", "abababababab", "abcabcabcabc"];

for (const pw of REPEAT_CASES) {
  const r = S.scorePassword(pw);
  check(
    `"${pw}" is flagged as a repeat`,
    r.score === 1 && (r.warning === "repeat" || r.warning === "common"),
    describe(pw)
  );
}

const STRONG_CASES = [
  "correct horse battery staple",
  "correcthorsebatterystaple",
  "Wq7#mLp2$vXn9",
  "טווס-ירוק-על-הגג-2026",
  "u8Rz!kQ4wE1@tY6^",
];

for (const pw of STRONG_CASES) {
  const r = S.scorePassword(pw);
  check(
    `"${pw}" reads as strong`,
    r.score === 4 && r.warning === null,
    describe(pw)
  );
}

const MIDDLE_CASES = ["Tr0ub4dor&3", "vaultkey88", "Shesh2026"];
for (const pw of MIDDLE_CASES) {
  const r = S.scorePassword(pw);
  check(
    `"${pw}" lands between weak and strong`,
    r.score >= 2 && r.score <= 3 && r.warning === null,
    describe(pw)
  );
}

{
  const base = "xk7Qm";
  let previous = 0;
  let ok = true;
  let where = "";
  for (const tail of ["", "9", "9v", "9vT", "9vT#", "9vT#p", "9vT#p2", "9vT#p2Ls"]) {
    const pw = base + tail;
    const r = S.scorePassword(pw);
    if (r.score < previous) {
      ok = false;
      where = `"${pw}" dropped from ${previous} to ${r.score}`;
      break;
    }
    previous = r.score;
  }
  check("the score never falls as characters are added", ok, where);
}

check(
  "the common-password list is a few hundred entries",
  S.COMMON_COUNT >= 250 && S.COMMON_COUNT <= 2000,
  `${S.COMMON_COUNT} entries`
);

if (failures > 0) {
  console.error(`\n${failures} check(s) failed.`);
  process.exit(1);
}
console.log("  All checks passed.");
