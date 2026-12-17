"use strict";

(function (root) {
  const COMMON = new Set(
    (
      "123456 password 12345678 qwerty 123456789 12345 1234 111111 1234567 " +
      "dragon 123123 baseball abc123 football monkey letmein shadow master " +
      "696969 mustang 666666 qwertyuiop 123321 1234567890 987654321 princess " +
      "1q2w3e4r sunshine iloveyou trustno1 batman zaq12wsx qazwsx 121212 " +
      "000000 654321 flower passw0rd password1 password12 password123 admin " +
      "welcome login solo starwars whatever qwerty123 hello freedom ninja " +
      "azerty superman 1qaz2wsx qwe123 michael jordan harley ranger jennifer " +
      "hunter buster soccer hockey killer george sexy andrew charlie thomas " +
      "robert access love ashley bailey knight matthew daniel andrea joshua " +
      "pepper maggie biteme jessica summer hannah amanda pussy fuckyou fuckme " +
      "asshole zxcvbnm asdfgh asdfghjkl computer internet samsung google " +
      "facebook yahoo linkedin twitter pokemon minecraft naruto liverpool " +
      "arsenal chelsea barcelona realmadrid manchester juventus cricket " +
      "tennis golfer rangers yankees cowboys lakers steelers eagles packers " +
      "dolphins raiders broncos cardinal jackson jordan23 michelle nicole " +
      "heather hunter2 secret purple orange yellow silver diamond phoenix " +
      "cheese banana apple chocolate cookie chicken pizza coffee whiskey " +
      "vodka guinness corvette porsche ferrari mercedes toyota honda nissan " +
      "yamaha harleydavidson mercury saturn jupiter merlin gandalf wizard " +
      "sparky scooter tigger snoopy garfield mickey pluto simba nemo bubbles " +
      "sunflower rainbow butterfly angel angels sweetie honey darling " +
      "babygirl babyboy lovely forever together kisses hottie anthony " +
      "gabriel joseph william richard edward patrick kevin brian steven " +
      "ronald donald jason justin brandon nathan austin dylan tyler zachary " +
      "cameron aaron adam alex alexander benjamin qwertyui 1q2w3e 1q2w3e4r5t " +
      "asdf1234 zaq1zaq1 trustme test test123 testing guest user default " +
      "root toor pass passwd changeme letmein123 iloveu 7777777 8675309 " +
      "112233 123qwe 159753 741852963 abcd1234 abcdefg a1b2c3 aa123456 " +
      "123abc qwerty1 monkey123 dragon123 shadow1 michael1 princess1 " +
      "sunshine1 samantha jasmine victoria elizabeth stephanie melissa " +
      "crystal destiny brittany taylor madison morgan sydney courtney " +
      "rachel megan lauren kayla alexis alyssa hailey kaitlyn newpassword " +
      "mypassword vaultpass 123456a a123456 123456789a p@ssw0rd p@ssword " +
      "1password qwer1234 asd123 asdasd qweqwe 121314 abc12345 passwort " +
      "motdepasse contrasena senha football1 baseball1 soccer1 hockey1 " +
      "basketball freedom1 welcome1 welcome123 admin123 administrator " +
      "sysadmin oracle postgres mysql blahblah whatever1 nothing anything " +
      "something everything nopassword hello123 hello1 hellokitty " +
      "tinkerbell spongebob superman1 batman1 matrix trinity morpheus " +
      "skywalker vader yoda jedi sith summer2024 winter2024 spring2024 " +
      "summer2025 winter2025 spring2025 qazwsxedc wasd wasdwasd poiuytrewq " +
      "mnbvcxz lkjhgfdsa 0987654321 11111111 22222222 12341234 5555555 " +
      "love123 loveme iloveyou1 imissyou computer1 internet1 google123 " +
      "starwars1 pokemon1 minecraft1 chelsea1 amanda1 nicole1 jessica1 " +
      "ashley1 daniel1 thomas1 charlie1 george1 harley1 buster1 soccer12 " +
      "letmein1 secret1 dragon1 master1 shadow123 killer1 ginger peanut " +
      "cocacola pepsi sprite fanta redbull heineken corona budweiser " +
      "marlboro camaro mustang1 firebird thunder lightning storm winter " +
      "spring autumn january february october november december monday " +
      "friday saturday sunday holiday vacation birthday christmas halloween " +
      "valentine newyear school teacher student college university library " +
      "hospital doctor nurse police fireman soldier captain sergeant " +
      "general admiral pirate viking samurai warrior hunter1 fisher farmer " +
      "gardener builder driver pilot sailor dancer singer painter writer " +
      "reader gamer player winner loser champion legend hero villain " +
      "shalom israel jerusalem telaviv haifa"
    ).split(" ")
  );

  const ROWS = [
    "1234567890",
    "qwertyuiop",
    "asdfghjkl",
    "zxcvbnm",
    "azertyuiop",
    "qwertzuiop",
  ];

  function isKeyboardRun(s) {
    if (s.length < 4) return false;
    for (const row of ROWS) {
      if (row.includes(s)) return true;
      const back = row.split("").reverse().join("");
      if (back.includes(s)) return true;
    }
    return false;
  }

  function isRunOfCodePoints(s) {
    if (s.length < 4) return false;
    const step = s.charCodeAt(1) - s.charCodeAt(0);
    if (step !== 1 && step !== -1) return false;
    for (let i = 2; i < s.length; i++) {
      if (s.charCodeAt(i) - s.charCodeAt(i - 1) !== step) return false;
    }
    return true;
  }

  function isRepeatedUnit(s) {
    if (s.length < 4) return false;
    for (let unit = 1; unit <= 4 && unit <= s.length / 2; unit++) {
      if (s.length % unit !== 0) continue;
      const head = s.slice(0, unit);
      let same = true;
      for (let i = unit; i < s.length; i += unit) {
        if (s.slice(i, i + unit) !== head) {
          same = false;
          break;
        }
      }
      if (same) return true;
    }
    return false;
  }

  function isCommon(lower) {
    if (COMMON.has(lower)) return true;
    const stem = lower.replace(/[0-9!@#$%^&*_.-]+$/, "");
    if (stem.length >= 4 && lower.length - stem.length <= 5 && COMMON.has(stem)) {
      return true;
    }
    return false;
  }

  function scorePassword(pw) {
    if (typeof pw !== "string" || pw.length === 0) {
      return { score: 0, warning: null };
    }

    const lower = pw.toLowerCase();
    if (isCommon(lower)) return { score: 1, warning: "common" };
    if (isRepeatedUnit(lower)) return { score: 1, warning: "repeat" };
    if (isRunOfCodePoints(lower) || isKeyboardRun(lower)) {
      return { score: 1, warning: "sequence" };
    }

    const chars = Array.from(pw);
    let pool = 0;
    if (/[a-z]/.test(pw)) pool += 26;
    if (/[A-Z]/.test(pw)) pool += 26;
    if (/[0-9]/.test(pw)) pool += 10;
    if (/[^A-Za-z0-9]/.test(pw)) pool += 33;
    if (pool === 0) pool = 26;

    const unique = new Set(chars).size;
    const effective = unique + (chars.length - unique) * 0.75;
    const bits = effective * Math.log2(pool);

    let score;
    if (bits < 36) score = 1;
    else if (bits < 60) score = 2;
    else if (bits < 80) score = 3;
    else score = 4;

    return { score, warning: null };
  }

  const api = { scorePassword, COMMON_COUNT: COMMON.size };

  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
  }
  if (root) {
    root.PasswordStrength = api;
  }
})(typeof window !== "undefined" ? window : null);
