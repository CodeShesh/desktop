# Changelog: Code Shesh Desktop

<!--
  FORMAT: this file is machine-parsed by scripts/release.ps1. Keep to it.

      ## [Unreleased]          <- the only section you ever edit by hand
      ### he
      - שורה קצרה אחת לכל שינוי
      ### en
      - one short line per change

      ## [0.1.7] - 2026-07-27  <- written in the version pull request
      ### he
      - ...
      ### en
      - ...

  Rules:
    * Every change lands with a bullet under [Unreleased], in BOTH languages,
      in the same edit that makes the change. Not later, not "at release time".
    * One line per bullet. A fix, a feature, or a change - phrased for a user,
      not for a developer. No issue numbers, no file names.
    * Only "- " bullets are read. Blank lines and prose are ignored, so notes
      to yourself are safe to leave here.
    * Both ### he and ### en must have at least one bullet or the release stops.

  What the release does with it:
    The version pull request renames [Unreleased] to [<version>] - <date> and
    opens a fresh empty [Unreleased] above it. The Release workflow publishes
    the [<version>] section as the release notes and never edits this file.
    See docs/desktop/releasing.md in GlikMedia/Shesh.
  This text is what users see in the update dialog, so write it for them.

  Everything inside this comment is invisible to the parser.
-->

## [Unreleased]
### he
- ב-Windows 11 האייקון של Code Shesh מופיע בשורת המשימות ליד השעון, ולא מוסתר מתחת לחץ. אם בחרתם בעצמכם להסתיר אותו, הבחירה שלכם נשמרת.
- כשמחברים את האפליקציה לחשבון, מחשב עם Windows 11 מופיע עכשיו כ-Windows 11 ולא כ-Windows 10.
- מראה חדש לכל המסכים וגם לחלון החיפוש המהיר: רקע אפור, משטחים מעוגלים בלי מסגרות, וטבעת שמראה כמה שניות נשארו לכל קוד.
- ההגדרות מסודרות לפי נושאים: נתונים, אבטחה, תצוגה, כללי, עדכונים ואודות. נעילת הכספת נמצאת בראש המסך, מתחת לחשבון, וניתוק החשבון בתחתיתו.
- סרגל תחתון חדש עם קודים, חשבון והגדרות, שמוצג גם בלי חשבון. הטלפונים עברו לתוך ההגדרות, מתחת לשורת החשבון.
- הסמלים בכותרת של מסך הקודים הוסרו, ואיתם מצב העריכה. כדי לערוך או למחוק קוד בוחרים אותו.
- לחיצה ימנית על קוד בוחרת אותו ומציגה בתחתית סרגל פעולות: העתקת קוד, עריכה, תיקיות, טלפונים ומחיקה. כשנבחרו כמה קודים מוצגות רק הפעולות שמתאימות לכמה קודים. מהמקלדת בוחרים במקש התפריט או ב-Shift+F10.
- הטקסטים בכל המסכים ובהודעות השגיאה נוסחו מחדש, באותו ניסוח כמו בשאר האפליקציות של קוד שש.
- אחרי ייבוא שבו חלק מהקודים לא נכנסו בגלל מגבלת התוכנית, ההודעה מציגה את מספר המגבלה רק כשיש כזה. אחרי ייצוא של קוד אחד כתוב "קוד אחד".
- שמות סוגי הקבצים בחלונות בחירת הקובץ מוצגים בעברית כשהאפליקציה בעברית.
- מקש Escape סוגר קודם את החלון הפתוח, ורק אחר כך מנקה את החיפוש.
- מחיקה של כמה קודים מוחקת בדיוק את הקודים שהופיעו בשאלת האישור.
- לפני מחיקה של קוד, שאלת האישור מזכירה שהשירות ימשיך לבקש קוד אימות בכניסה, ואומרת מה אפשר לשחזר אחרי המחיקה.
- במסך הקודים בלי חשבון, הסנכרון עם חשבון הוא עכשיו כפתור בקצה הכותרת.
- בלי חשבון, ההגדרות נפתחות באזהרה שהקודים שמורים רק במחשב הזה ואין להם גיבוי, עם כפתור לסנכרון עם חשבון.
- המפתח שמקבלים מהשירות נקרא עכשיו "מפתח הגדרה", והקוד שמקישים בשיחה נקרא "קוד אישי לשיחה".
- קוד בלי לוגו מציג שתי אותיות מהשם במקום אות אחת, גם בחלון החיפוש המהיר.
- האותיות של קוד בלי לוגו מדלגות על סימנים ואימוג'י בשם: "Acme - Work" מציג AW ולא A-.
- הלוגואים של השירותים מוצגים עכשיו בצבע של המותג, גדולים יותר ובלי אריח מאחוריהם. קוד בלי לוגו עדיין מציג שתי אותיות על אריח. לשירותים של Microsoft יש עכשיו לוגו.
- בדף הטלפונים, הכפתור שמוסיף קוד לטלפון נקרא עכשיו "שיוך קוד".
- בדף הטלפונים, הפעלה של "כל הקודים" כבר לא מוחקת את הרשימה: כיבוי המתג לפני השמירה מחזיר את הקודים שהיו.
- שינוי שנעשה בדף הטלפונים בזמן שהשמירה בדרך כבר לא מוצג כאילו נשמר.
- יותר מרווח בין החלק העליון של החלון לבין התוכן, בכל המסכים.
- שורת הכותרת של החלון מתאימה את עצמה לערכת הנושא שבחרתם: בהירה בערכה הבהירה וכהה בערכה הכהה.
- פס הגלילה מוצג רק בזמן גלילה, ונעלם זמן קצר אחריה.
- החלון נפתח כשהדף שלו כבר מצויר: בלי דף ריק לרגע, ובלי שורת כותרת שמחליפה שפה או צבע אחרי הפתיחה. בעברית שורת הכותרת נשארת מימין לשמאל גם כשהחלון חוזר מהמגש.
- חלון שנסגר כשהוא מוגדל על כל המסך נפתח עכשיו בגודל ובמקום הרגילים שלו, ולא מוגדל.
- חלון שנסגר כשהוא מוגדל על מסך שכבר לא מחובר נפתח עכשיו על מסך מחובר.
- כשהכספת ננעלת, החלונות הפתוחים נסגרים.
- על הלוגו של כל קוד ברשימה מוצג עכשיו המספר שלו. בדף הטלפונים, ברשימה שממנה משייכים קוד כבר לא מופיע מספר.
### en
- On Windows 11 the Code Shesh icon now shows on the taskbar next to the clock instead of hiding under the arrow. If you chose to hide it yourself, your choice is kept.
- When you link the app to an account, a Windows 11 computer now shows as Windows 11 instead of Windows 10.
- A new look for every screen and for the quick search window: a grey page, rounded surfaces without frames, and a ring that shows how many seconds each code has left.
- Settings are arranged by topic: Data, Security, Display, General, Updates and About. Lock vault is at the top of the screen, under the account, and Disconnect account is at the bottom.
- A new bottom bar with Codes, Account and Settings, shown without an account too. Phones moved into Settings, under the account row.
- The icons in the header of the codes screen are gone, and edit mode with them. To edit or delete a code, select it.
- A right click on a code selects it and shows an action bar at the bottom: Copy code, Edit, Folders, Phones and Delete. With several codes selected, only the actions that fit several codes are shown. From the keyboard, press the context menu key or Shift+F10.
- The texts on every screen and in the error messages were rewritten, with the same wording as the other Code Shesh apps.
- After an import that leaves some codes out because of the plan limit, the message shows the limit number only when there is one. After an export of one code it reads "1 code".
- The file type names in the file windows are shown in Hebrew when the app is in Hebrew.
- Escape closes the open window first, and clears the search only after that.
- Deleting several codes removes exactly the codes that the confirmation asked about.
- Before a code is deleted, the confirmation reminds you that the service will still ask for a verification code when you sign in, and says what can be restored.
- On the codes screen without an account, Sync is now a button at the end of the header.
- Without an account, Settings opens with a warning that your codes are stored only on this computer and have no backup, with a button to sync with an account.
- The key you get from a service is now called "setup key", and the code you enter in a call is called "personal call code".
- A code without a logo shows two letters of its name instead of one, in the quick search window too.
- The letters of a code without a logo skip signs and emoji in the name: "Acme - Work" shows AW, not A-.
- Brand logos now show in the brand's own colour, larger and without a tile behind them. A code without a logo still shows its two letters on a tile. Microsoft services now have their logo.
- On the phones page, the button that adds a code to a phone is now called "Assign code".
- On the phones page, turning "All codes" on no longer loses the list: turning the switch off again before saving brings the codes back.
- A change made on the phones page while a save is on its way is no longer shown as saved.
- More room between the top of the window and the content, on every screen.
- The title bar of the window follows the theme you chose: light in the light theme and dark in the dark theme.
- The scrollbar shows only while you scroll, and goes away shortly after.
- The window opens with its page already drawn, with no empty page for a moment and no title bar that changes its language or colour after it opens. In Hebrew the title bar also stays right to left when the window comes back from the tray.
- A window that was closed maximized now opens at its normal size and place, not maximized.
- A window that was closed maximized on a screen that is no longer connected now opens on a connected screen.
- When the vault locks, open windows close.
- Each code in the list now shows its number on its logo. On the phones page, the list you assign a code from no longer shows numbers.

## [0.3.0] - 2026-12-20
### he
- בהפעלה הראשונה יוצרים קודם את הכספת, ורק אחר כך מחברים את החשבון.
- בזמן ההמתנה לאישור החיבור באתר אפשר לפתוח שוב את דף האישור או לבטל. גם חיבור מחדש מחכה לאישור באותו מסך.
- לפני ניתוק החשבון מוצג אילו קודים יימחקו מהמחשב ואילו יישארו בו.
- בלשונית החשבון מופיעה רשימת המכשירים המחוברים, ואפשר להסיר ממנה מכשיר אחר.
- שינוי בקוד שהשרת סירב לקבל מסומן בקוד, עם הסיבה.
- כשהשרת כבר לא מכיר את החשבון בחיבור מחדש, האפליקציה מציעה לנתק ולהתחבר שוב.
- מדיניות של ארגון כבר לא מונעת לנתק את המחשב הזה מהחשבון.
- כשהארגון מחייב גרסה חדשה יותר, מסך העדכון מציע גם לנתק את המחשב הזה מהחשבון.
- ייבוא מדלג על קודי HOTP ו-Steam ואומר כמה קודים דילג.
- מגבלת הקודים בחשבון סופרת רק את הקודים שלכם, בלי הקודים המשותפים של הארגון.
- קודים משותפים של הארגון מופיעים אחרי הסנכרון הראשון שאחרי העדכון.
- מי שכיבה את איסוף נתוני השימוש נשאר עם האיסוף כבוי גם אחרי העדכון.
- ההגדרות של נתוני השימוש ושל דוחות הקריסה אומרות עכשיו שהם כוללים מזהה אקראי של ההתקנה, ונתוני השימוש נשלחים רק אחרי פתיחת הכספת.
- הסרת קודים מטלפון שמקבל את כל הקודים משאירה בו את שאר הקודים בחשבון, גם קודים שלא נמצאים במחשב הזה.
### en
- On first run you create the vault first, and connect the account after that.
- While the connection waits for approval on the website, you can open the approval page again or cancel. A reconnect waits on the same screen.
- Before you disconnect the account, the app shows which codes will be removed from this computer and which will stay.
- The Account tab lists the connected devices, and you can remove another device from it.
- A change to a code that the server refused is marked on the code, with the reason.
- When the server no longer knows the account on a reconnect, the app offers to disconnect and connect again.
- An organization's policy no longer stops you from disconnecting this computer.
- When your organization requires a newer version, the update screen also offers to disconnect this computer from the account.
- Import skips HOTP and Steam codes and says how many it skipped.
- The account's code limit counts only your own codes, not the organization's shared codes.
- The organization's shared codes appear after the first sync that follows this update.
- If you turned usage statistics off, they stay off after this update.
- The usage data and crash report settings now say they include a random ID for this installation, and usage data is sent only after the vault is unlocked.
- Removing codes from a phone that receives all codes keeps the account's other codes on it, including codes that are not on this computer.

## [0.2.0] - 2026-12-17
### he
- הלוגואים של השירותים מגיעים עכשיו רק מאוסף Simple Icons. לשירות שאין לו סמל מתאים באוסף מוצגת האות הראשונה של שם הקוד. גם מסך הייבוא מציג עכשיו סמל כללי במקום הלוגו של אפליקציות אחרות.
- האפליקציה מאמתת עכשיו את כללי הארגון במפתח החתימה של השרת החי, ולא סומכת יותר על מפתח הפיתוח. מפתח שהיא לא מכירה כבר לא נועל אותה בהגדרות המחמירות, והיא ממשיכה עם הכללים האחרונים שקיבלה.
- כספת שנשמרה לאחרונה בגרסה 0.1.31 או בגרסה מוקדמת יותר כבר לא נפתחת. כדי לשמור עליה, פתחו אותה בגרסה הנוכחית ושנו בה משהו לפני העדכון.
- קישור שהשם שלו הוא כתובת מייל ואין בו מנפיק מקבל עכשיו בטופס הוספת קוד את אותו שם כמו בייבוא.
- הסנכרון אף פעם לא עובר לחיבור לא מוצפן. מחשב שהחיבור שלו לא יכול להיות מוצפן מתבקש להתחבר מחדש, ושום דבר לא נשלח.
- עותק נייד מקבל הצעה לעדכון רק כשיש לגרסה קובץ ZIP נייד, ולא מריץ יותר את תוכנת ההתקנה הרגילה.
- ניתוק החשבון כשאין חיבור לשרת עדיין מנתק את המחשב, ועכשיו גם אומר שאם המחשב עדיין מופיע ברשימת המחשבים המחוברים באתר, אפשר להסיר אותו שם.
- תיקייה ששמה שונה בלי חיבור לשם שבינתיים נוצר באתר חוזרת לשם שלה בשרת, והסנכרון כבר לא נתקע.
- תיקייה שנוצרה בדסקטופ ובאתר באותו שם מתאחדת לתיקייה אחת עם כל הקודים, ותיקיות שהוחלפו או נמחקו בלי חיבור כבר לא תוקעות את הסנכרון.
- שם חדש לתיקייה שלא הגיע לשרת בגלל תקלה זמנית נשלח שוב בסנכרון הבא, ולא חוזר לשם הישן.
- ניתוק המחשב מהחשבון בזמן סנכרון כבר לא מצמיד קודים חדשים לחשבון שנותק.
- קודים משותפים של הארגון שומרים על התיקייה שלהם בכל סנכרון, גם אצל חברים מסונפים.
- שינוי של קוד באתר, כמו שם חדש, תיקייה או סוד שהוחלף, מגיע עכשיו גם למחשב שכבר סנכרן את הקוד.
- סוד, אלגוריתם, מספר ספרות ומשך קוד שנערכו באפליקציה נשלחים עכשיו לשרת, ומגיעים לאתר ולשאר המכשירים.
- קוד שהשרת לא מצליח לקרוא כבר לא נמחק מהמחשב, והעותק המקומי נשאר.
- מדיניות הארגון מזהה עכשיו את הארגון לפי המזהה החדש שהשרת שולח.
- האפליקציה מזהה עכשיו את החשבון המחובר לפי המזהה החדש שהשרת שולח, גם בבדיקה שמדיניות הארגון נכתבה לחשבון הזה.
- קודים שמסונכרנים עם האתר מזוהים עכשיו לפי המזהה החדש שהשרת שולח, גם בשיוך קודים למספרי טלפון.
- כספת מגרסה קודמת נפתחת כרגיל ועוברת למזהים החדשים בסנכרון הראשון, בלי לחבר את המחשב מחדש.
- התיקיות של הארגון מזוהות עכשיו לפי המזהים החדשים שהשרת שולח. בכספת מגרסה קודמת הן חוזרות בסנכרון הראשון.
- ניתוק מתוך האפליקציה ממשיך לנתק רק את המחשב הזה, גם כשהשרת מזהה אותו לפי המזהה החדש.
- התיקיות ומספרי הטלפון שלך מזוהים עכשיו לפי המזהים החדשים שהשרת שולח. בכספת מגרסה קודמת התיקיות, וגם שינויי שם ומחיקות של תיקיות שעוד לא נשלחו, נשמרים בסנכרון הראשון.
- הקשחת אבטחה: האפליקציה טוענת רק תוכן שהותקן איתה, וכל חלון מקבל רק את הפעולות שהוא באמת צריך
- ייצוא מוצפן בסיסמה הוא עכשיו ברירת המחדל, בפורמט ש-Aegis, 2FAS ו-Ente יודעים לפתוח
- אפשר לייבא גיבוי מוצפן כזה בחזרה, והאפליקציה מבקשת את הסיסמה של הקובץ
- חיבור לחשבון נעשה רק לכתובת שרת מאובטחת, כדי שאף אחד בדרך לא יוכל לקרוא את פרטי החיבור
- אחרי החלפת סיסמת האב גם קובץ הגיבוי שלצד הכספת מתחדש, כך שהסיסמה הישנה כבר לא פותחת אותו
- עדכון שממתין להתקנה נבדק שוב בפתיחת האפליקציה, ונזרק אם הוא לא באמת מגיע מאיתנו
- מד חוזק לסיסמת הכספת, גם ביצירת הכספת וגם בהחלפת הסיסמה, עם אזהרה ברורה על סיסמה שקל מדי לנחש
- הכספת ננעלת אוטומטית גם אם חלון האפליקציה נתקע, ולא רק כשהוא פועל כרגיל
- סריקת QR מהמסך מציגה עכשיו הודעה ברורה בזמן שהמסכים מצולמים, כדי שתמיד יהיה ברור שצולמה תמונת מסך
- כותרת קובץ הכספת נחתמת יחד עם התוכן, כך שעריכה שלה מחוץ לאפליקציה מזוהה
- דוחות קריסה נשלחים עכשיו באותה דרך מאובטחת שבה נשלח כל שאר המידע באפליקציה
- כשהשרת מבקש להאט בגלל יותר מדי בקשות, האפליקציה אומרת את זה בשפה שלכם במקום הודעת שגיאה כללית
- סריקת QR מהמסך כבר לא מקפיאה את החלון, וההודעה על צילום המסכים באמת נראית לאורך הצילום
- הודעות שגיאה ואזהרה במצב בהיר נצבעו באדום כהה יותר, כך שהן קריאות הרבה יותר
- כפתור המחיקה בבחירה מרובה קיבל במצב כהה אדום כהה יותר, כך שהכיתוב שעליו קריא יותר
- תעבורת הסנכרון מוצפנת כעת למחשב הזה בלבד, בשני הכיוונים
- הוחלף מפתח האבטחה שאיתו התוכנה מוודאת עדכונים עתידיים, כחלק מחיזוק שרשרת העדכונים
- מתגי השפה במסך הפתיחה ובמסך פתיחת הכספת עובדים עכשיו תמיד, גם כשבחירה ישנה או חשבון מחובר קבעו שפה אחרת
- חיזוק פנימי של בדיקת כתובת השרת בחיבור לחשבון ובחידוש החיבור - אין שינוי בשימוש.
- קוד שמשך התוקף שלו ארוך מ-120 שניות נדחה עכשיו בהוספה בהודעה ברורה ומדולג בייבוא, במקום להישמר כקוד של 30 שניות שלא מתאים לשירות
- הודעת הייבוא כבר לא מתארת כל קוד שדולג ככפילות
- עדכון מותקן רק כשמספר הגרסה שלו חתום יחד עם הקובץ ותואם לגרסה שהשרת הודיע עליה
- החלון הראשי כבר לא מקבל הרשאה לבדוק או להתקין עדכונים בעצמו, כי העדכון רץ בתוך האפליקציה
- קישור הגדרה שכותב את מספר הספרות, משך הקוד או האלגוריתם באותיות גדולות נקרא עכשיו נכון בחלון הוספת הקוד
- אפשר לשמור שינוי בקוד שמשך התוקף שלו קצר מ-5 שניות, למשל שינוי שם
- קוד של 7 ספרות נשמר עכשיו עם 7 ספרות, ואפשר לבחור 7 בחלון הוספת הקוד ועריכתו
- שם תיקייה ארוך מ-100 תווים או שם של תיקייה שכבר קיימת נדחה מיד עם הסבר, במקום להיכשל בכל סנכרון
- ניסוח ברור יותר בכמה מסכים של המתקין ובקובץ ההסבר של הגרסה הניידת
- ניתוק המחשב מהחשבון ברשת איטית או לא יציבה מנתק רק את המחשב הזה, ואף פעם לא את שאר המחשבים בחשבון
- קוד שנשמר עם תיקייה שבינתיים נמחקה באתר ממשיך לסנכרן את שאר התיקיות שלו
- שינוי תיקיות של קוד כבר לא מחזיר שם או סמל ישנים שהוחלפו באתר באותו רגע
- שם תיקייה עם תווים בלתי נראים בתחילתו או בסופו, למשל אחרי הדבקה, נבדק כמו שהשרת בודק אותו ולא נתקע בכל סנכרון
- הוספת קודים למספר טלפון בבחירה מרובה שומרת בדיוק את הקודים שנבחרו, גם כשנבחרו כולם, כך שקוד חדש לא יוקרא לטלפון הזה בלי שבחרת בו
- העתקת קוד שנכשלה בחלון המהיר מציגה הודעת שגיאה במקום "הועתק", והחלון נשאר פתוח כדי לנסות שוב
- רק הדגל --background מפעיל את התוכנה ישר למגש; כינויים ישנים כמו --minimized כבר לא מוכרים
- חיבור מחדש לחשבון דורש כתובת שרת מאובטחת (https) גם למחשב שחובר בעבר בכתובת לא מאובטחת
### en
- Service logos now come only from the Simple Icons collection. A service without a suitable icon there shows the first letter of the code's name instead. The import screen now shows a generic icon instead of other apps' logos.
- The app now checks organization rules against the live server's signing key and no longer trusts the development key. A key it does not know no longer locks it into the strictest settings: it keeps the last rules it accepted.
- A vault last saved by version 0.1.31 or earlier no longer opens. To keep it, open it in the current version and make any change before you update.
- A link whose name is an email address and that has no issuer now gets the same name in the add-code form as on import.
- Sync never falls back to an unencrypted connection. A computer whose connection cannot be encrypted is asked to reconnect, and nothing is sent.
- A portable copy is offered an update only when the release has a portable ZIP, and no longer runs the regular installer.
- Disconnecting the account without a server connection still disconnects this computer, and now also tells you that if it still appears under Linked computers on the website, you can remove it there.
- A folder renamed offline to a name that was created on the website meanwhile goes back to its server name, and the sync no longer gets stuck.
- A folder created with the same name in the app and on the website becomes one folder with all its codes, and folders swapped or deleted while offline no longer block the sync.
- A new folder name that did not reach the server because of a temporary failure is sent again on the next sync instead of going back to the old name.
- Disconnecting the computer from the account during a sync no longer ties new codes to the disconnected account.
- Shared organization codes keep their folder on every sync, also for affiliated members.
- A change to a code on the website, such as a new name, a folder or a replaced secret, now reaches a computer that already synced it.
- A secret, algorithm, digit count or period edited in the app now goes to the server and reaches the website and your other devices.
- A code the server cannot read is no longer deleted from this computer; the local copy stays.
- The organization policy now identifies the organization by the new id the server sends.
- The app now identifies the connected account by the new id the server sends, including when it checks that the organization policy was issued for this account.
- Codes synced with the website are now matched by the new code id the server sends, including when codes are assigned to phone numbers.
- A vault from an earlier version opens as usual and moves to the new ids on its first sync, with no need to connect the computer again.
- The organization folders are now matched by the new ids the server sends. In a vault from an earlier version they come back on the first sync.
- Disconnecting from inside the app still disconnects only this computer now that the server names it by its new id.
- Your folders and phone numbers are now matched by the new ids the server sends. In a vault from an earlier version, the folders and any folder renames and deletions not yet sent are kept on the first sync.
- Security hardening: the app now loads only the content shipped with it, and each window gets only the actions it actually needs
- A password-encrypted export is now the default, in a format Aegis, 2FAS and Ente can open
- Such an encrypted backup can be imported back, and the app asks for the file's password
- Connecting to an account now only works with a secure server address, so nobody on the way can read your sign-in details
- Changing the master password now also refreshes the backup file kept beside the vault, so the old password no longer opens it
- An update waiting to be installed is checked again when the app starts, and thrown away if it did not really come from us
- A strength meter for the vault password, both when you create the vault and when you change it, with a clear warning for a password that is too easy to guess
- The vault now locks itself automatically even if the app window freezes, not only when it is running normally
- Scanning a QR from the screen now shows a clear notice while your displays are being captured, so it is always obvious that a screenshot was taken
- The vault file's header is now signed together with its contents, so editing it outside the app is detected
- Crash reports are now sent over the same secured connection everything else in the app uses
- When the server asks you to slow down after too many requests, the app now says so in your language instead of showing a general error
- Scanning a QR from the screen no longer freezes the window, and the capture notice stays visible for the whole capture
- Error and warning messages in the light theme now use a darker red, so they are much easier to read
- The delete button in multi-select now uses a darker red in the dark theme, so its label is easier to read
- Sync traffic is now encrypted to this computer only, in both directions
- The security key the app uses to verify future updates was replaced, as part of hardening the update chain
- The language switches on the welcome and unlock screens now always work, even when an older choice or a connected account had set a different language
- Internal hardening of how the server address is checked when connecting an account and when renewing the connection, with no change in use.
- A code that lasts longer than 120 seconds is now refused with a clear message when you add it, and skipped when you import it, instead of being saved as a 30-second code that does not match the service
- The import summary no longer calls every skipped code a duplicate
- An update is installed only when its version number is signed together with the file and matches the version the server announced
- The main window no longer gets permission to check for or install updates itself, since updating runs inside the app
- A setup link that writes the digits, the period or the algorithm in capital letters is now read correctly in the add-code window
- A code that lasts less than 5 seconds can now be saved after a change, such as a new name
- A 7-digit code is now saved with 7 digits, and 7 can be picked in the add-code and edit windows
- A folder name longer than 100 characters, or the name of a folder you already have, is refused right away with an explanation instead of failing every sync
- Clearer wording on some installer screens and in the portable edition's read-me file
- Disconnecting this computer on a slow or unstable network disconnects only this computer, never the other computers on the account
- A code saved with a folder that was deleted on the website meanwhile keeps syncing its other folders
- Changing a code's folders no longer brings back an old name or logo that was just changed on the website
- A folder name with invisible characters at its start or end, for example after pasting, is checked the way the server checks it and no longer gets stuck on every sync
- Adding codes to a phone number in multi-select keeps exactly the codes chosen, even when that is all of them, so a new code is not read out to that phone unless you choose it
- A copy that fails in the quick window now shows an error instead of "copied", and the window stays open to try again
- Only the --background flag starts the app straight in the tray; old spellings such as --minimized are no longer recognized
- Reconnecting the account needs a secure (https) server address, also on a computer that was once connected over an insecure one

## [0.1.31] - 2026-08-06
### he
- התיקיות של הארגון מוצגות עכשיו גם באפליקציה, לצד התיקיות שלכם, מסומנות בכחול ובסמל בניין בדיוק כמו באתר
- לחיצה על תיקייה של הארגון מסננת את הקודים ששייכים לה, ומופיעה שורה קצרה שמסבירה מאיזה ארגון הם מגיעים
- אפשר להסתיר את התיקיות של הארגון בלחיצה על סמל העין שליד התיקיות; הקודים עצמם אף פעם לא נעלמים
- ספרות הקוד מוצגות עכשיו באותה גופן בדיוק כמו באתר
- שורת "הקוד הבא" קטנה ושקטה יותר, כך שהקוד הנוכחי בולט
### en
- Your organization's folders now appear in the app too, beside your own, in blue with a building mark exactly like the website
- Opening one of the organization's folders filters the codes in it and shows a short line saying which organization they come from
- The organization's folders can be put away with the eye button beside the folders; no code is ever hidden by it
- Code digits are now set in exactly the same typeface as the website
- The "next code" line is smaller and quieter, so the current code stands out

## [0.1.30] - 2026-08-05
### he
- הספירה לאחור מוצגת עכשיו כפס לרוחב תחתית הכרטיס, עם מספר השניות לצידו, בדיוק כמו באתר ובתוסף הדפדפן
- הפס ומספר השניות מחליפים צבע לפי הזמן שנותר: כחול, כתום מעשר שניות ואדום מחמש שניות
- אפשר להחליף בין מצב בהיר לכהה כבר במסך הפתיחה ובמסך פתיחת הכספת, בלחיצה על סמל השמש או הירח
- קוד ששותף על ידי הארגון מסומן עכשיו בתג עם שם הארגון, בדיוק כמו באתר
- בקוד של הארגון אי אפשר לשנות שם, לוגו ומפתח סודי ואי אפשר למחוק אותו, אבל אפשר לשייך אותו לתיקיות שלכם ולטלפונים שלכם כרגיל
### en
- The countdown is now a bar along the bottom of each code card with the seconds beside it, exactly like the website and the browser extension
- The bar and the seconds change colour with the time left: blue, amber from ten seconds, red from five
- Light and dark can now be switched from the welcome screen and the unlock screen, with a sun and a moon button
- A code your organization shared with you now carries a badge with the organization's name, exactly like the website
- An organization's code keeps its name, logo and secret key as the organization set them and cannot be deleted here, while filing it in your own folders and pointing your own phones at it work as usual

## [0.1.29] - 2026-08-05
### he
- חיזוק פנימי של הצגת הטקסטים באפליקציה - אין שינוי בשימוש.
- מחשבים בחשבון ארגוני מקבלים עכשיו את מדיניות הארגון: תקרה לזמן הנעילה האוטומטית, חסימת ייצוא קודים, וחיוב להשאיר את המחשב מחובר לחשבון
- הגדרת הנעילה האוטומטית נשמרת מעכשיו בתוך הכספת המוצפנת; הבחירה הקיימת שלכם עוברת אליה אוטומטית
- ארגון שמחייב גרסה מינימלית יציג מסך עדכון חוסם, עם כפתור עדכון בתוך התוכנה
### en
- Internal hardening of how the app renders its texts, with no change in use.
- Computers on an organization account now follow the organization's policy: a ceiling on the auto-lock delay, blocked code export, and a requirement to keep the computer connected to the account
- The auto-lock setting is now kept inside the encrypted vault; your existing choice moves across automatically
- An organization that requires a minimum version now shows a blocking update screen with an in-app update button

## [0.1.28] - 2026-07-29
### he
- הגדרה חדשה: הפעלה אוטומטית עם Windows. התוכנה תעלה ברקע למגש המערכת בהפעלת המחשב (כבוי כברירת מחדל)
- הפעלה ברקע לא פותחת חלון; לחיצה על סמל המגש פותחת את מסך הנעילה כרגיל
- כיבוי ההגדרה מסיר את ההפעלה האוטומטית מיד, והסרת התוכנה מנקה אותה תמיד
- תיקון: יציאה מהתוכנה כשהחלון ממוזער למגש לא תשאיר את החלון נסתר בהפעלה הבאה
### en
- New setting: start automatically with Windows. The app comes up in the background, in the system tray, when the computer starts (off by default)
- A background start opens no window; clicking the tray icon opens the lock screen as usual
- Turning the setting off removes the automatic start immediately, and uninstalling always clears it
- Fixed: quitting while the window was minimized to the tray no longer leaves the window hidden on the next launch

## [0.1.27] - 2026-07-29
### he
- ברשימת התוכניות של Windows היצרן מוצג עכשיו כ-Code Shesh במקום שם חסר
- תוקנה תיבת הודעה ריקה שקפצה בהסרה כשהתוכנה פועלת. כעת מוסבר בבירור מה עושה כל כפתור
- הסימון "מחיקת כל נתוני התוכנה" בהסרה מוחק סוף-סוף גם את הכספת עצמה, והנוסח שלו מזהיר שהפעולה אינה הפיכה
- בהסרה כבר לא קופצת בחירת שפה מיותרת: ההסרה בעברית במחשב בעברית, באנגלית בכל השאר
### en
- Windows' program list now shows the publisher as Code Shesh instead of a missing name
- Fixed the blank message box that appeared when uninstalling while the app was running. Both buttons are now explained
- The "delete all app data" option in the uninstaller finally erases the vault itself, and its wording warns that this cannot be undone
- Uninstalling no longer pops a pointless language picker: it follows the computer's language, like the installer

## [0.1.26] - 2026-07-28
### he
- הודעת העדכון מציגה "מה חדש?": לחיצה פותחת בתוכה את רשימת השינויים של הגרסה החדשה, לפני שמחליטים לעדכן
- רשימת השינויים נפתחת גם ממסך ההגדרות באותה צורה, ונסגרת בלחיצה נוספת או ב-Esc
- תוקן: אחרי כל עדכון נשאר במגש המערכת אייקון מת נוסף של הגרסה הישנה. עכשיו האייקון יורד עם היציאה, בכל עדכון, סגירה או יציאה
- אייקונים ישנים במגש המערכת מנוקים אוטומטית בהפעלת התוכנה, בלי להעביר עליהם את העכבר
### en
- The update notice now offers "What's new?": it expands in place to the new version's change list, before you decide to update
- The same expandable change list is used in Settings, and closes on a second click or with Esc
- Fixed: every update left one more dead tray icon of the old version behind. The icon is now removed on the way out, on update, close and quit alike
- Old leftover tray icons are cleaned up automatically when the app starts, without having to hover over them

## [0.1.25] - 2026-07-28
### he
- תוקן: הקלדה אוטומטית לא עבדה כלל כשמחזיקים את Ctrl רגע אחרי Ctrl+Enter. הקוד נבלע ושום דבר לא הוקלד
- בחלון החיפוש המהיר Enter מעתיק את הקוד וגם מקליד אותו לחלון שהיה פעיל, ו-Ctrl+Enter מקליד בלבד
- תחתית חלון החיפוש המהיר מציגה מראש לאיזה חלון הקוד יוקלד
- כל פעולה בחלון החיפוש המהיר מציגה אישור ("הועתק והוקלד" / "הועתק") במקום להיעלם בשקט
### en
- Fixed: auto-type did nothing at all if Ctrl was still held a moment after Ctrl+Enter. The code was swallowed and nothing was typed
- In the quick palette Enter now copies the code and types it into the window you came from; Ctrl+Enter types only
- The quick palette footer names, up front, the window the code will be typed into
- Every quick-palette action now confirms itself ("Copied and typed" / "Copied") instead of vanishing silently

## [0.1.24] - 2026-07-28
### he
- תוקן: כשהשרת אינו זמין (אין אינטרנט, השרת כבוי או חסום בחומת אש) התוכנה נתקעה לעשרות שניות בכל ניסיון סנכרון. עכשיו כל פנייה לשרת רצה ברקע והחלון, הקודים והלחיצות ממשיכים לעבוד רגיל
- הקודים זמינים תמיד גם ללא חיבור: פתיחת הכספת, הצגת הקודים והעתקתם אינן ממתינות לשרת אף פעם
- נוסף מצב "אין חיבור לשרת" לתגית הסנכרון בראש המסך, במקום להמשיך להציג "מסונכרן" כשהסנכרון בעצם נכשל
- כשהשרת אינו מגיב, הניסיונות מתרווחים מאליהם (30 שניות, דקה, שנתיים דקות ועד 5 דקות) במקום לנסות שוב כל 30 שניות, והחיבור חוזר מעצמו ברגע שהשרת שב לפעול
- ניתוק זמני מהרשת כבר לא גורם להודעת "נדרש חיבור מחדש". רק שרת שממש דחה את החיבור עושה זאת
- לכל פנייה לשרת, כולל בדיקת עדכונים והורדתו, נקבעו מגבלות זמן ברורות כדי שלא תוכל להיתקע ללא הגבלה

### en
- Fixed: when the server was unreachable (no internet, server down, or blocked by a firewall) the app froze for tens of seconds on every sync attempt. Every server call now runs in the background and the window, codes and clicks keep working normally
- Your codes are always available offline: unlocking the vault, showing codes and copying them never wait for the server
- Added a "No server connection" state to the sync chip, instead of still showing "Synced" when syncing had actually failed
- When the server does not answer, retries space themselves out automatically (30s, 1min, 2min, up to 5min) instead of retrying every 30 seconds, and syncing resumes on its own as soon as the server is back
- A brief network drop no longer triggers the "Reconnect needed" prompt. Only a server that actually refused the session does
- Every server call, including the update check and download, now has an explicit time limit so it can never hang indefinitely

## [0.1.23] - 2026-07-28
### he
- הוספת קוד מתחילה עכשיו במסך בחירה נוח: סריקת QR מהמסך, העלאת תמונת QR, הדבקת תמונה מהלוח או הזנה ידנית (כל אפשרות עם הסבר קצר)
- טופס הוספת/עריכת קוד עוצב מחדש: שם השירות, מזהה החשבון, בחירת לוגו, שיוך טלפונים ותיקיות. הכל בסדר ברור עם כפתורי שמירה, מחיקה וביטול בסוף
- בחירת הלוגו מוצגת כבר בטופס עצמו, עם חיפוש ורשת סמלים שנפתחת מיד (בלי צורך ללחוץ קודם על עיגול הסמל)
- שיוך תיקיות בטופס הפך לתגיות: אפשר לחפש תיקייה, להסיר בלחיצה, וגם ליצור תיקייה חדשה תוך כדי הוספת הקוד
- שיוך טלפונים בטופס הפך גם הוא לתגיות עם סימון "ראשי", ומספר שמקבל את כל הקודים מוצג ככזה ואינו ניתן לשינוי מכאן
- ניהול התיקיות עבר לחלון קופץ נוח שנפתח מכפתור בקצה שורת התיקיות, עם הסבר, הוספה מהירה ושינוי שם או מחיקה לכל תיקייה
- רשימות הקודים בבחירה (למשל שיוך קוד למספר טלפון) מציגות עכשיו גם את מזהה החשבון, כך שכמה קודים באותו שם כבר לא נראים זהים; גם החיפוש מוצא לפי מזהה החשבון
- תוקן: באנגלית חצי החזרה הצביעו לכיוון הלא נכון
### en
- Adding a code now starts with a chooser: scan a QR from the screen, upload a QR image, paste an image from the clipboard, or enter it manually (each with a one-line explanation)
- The add/edit code form was redesigned: service name, account identifier, logo, phones and folders in a clear order, with Save, Delete and Cancel at the end
- The logo picker is now visible right inside the form, with a search box and an instantly-scrollable grid (no need to click the logo circle first)
- Folder assignment in the form is now chips: search a folder, remove one with a click, or create a brand-new folder without leaving the form
- Phone assignment in the form is chips too, with a "primary" tag; a number that already receives every code is shown as such and is not editable from here
- Folder management moved into a modal opened from the end of the folder row, with an explanation, quick add, and rename or delete per folder
- Code pickers (such as attaching a code to a phone) now show the account identifier as well, so several codes with the same name are no longer indistinguishable; search matches the account too
- Fixed: in English the "back" arrows pointed the wrong way

## [0.1.22] - 2026-07-28
### he
- כפתור "התחבר" בכותרת במצב מקומי בלבד, שפותח את מסך ההתחברות לחשבון
- האפליקציה מכבדת את מגבלת הקודים של התוכנית: הוספת קוד חדש נחסמת עם הודעה ברורה, וייבוא מייבא רק עד למכסה שנותרה ומסביר כמה קודים דולגו ולמה
- מסך החשבון מסמן באדום כשמספר הקודים הגיע או עבר את מגבלת התוכנית, ומסביר שהקודים העודפים לא יסונכרנו (קודים קיימים אף פעם לא נמחקים)
- שגיאת סנכרון בגלל מגבלת התוכנית מוצגת כהודעה מובנת במקום "שגיאת סנכרון" כללית
- בעברית שורת הכותרת של החלון מיושרת ימינה כמו שצריך: הכותרת מימין וכפתורי החלון משמאל, ומתחלף מיד עם שינוי השפה
### en
- A "Connect" button now sits in the header in local-only mode and opens the account connect screen
- The app now respects the account plan's code limit: adding a new code is blocked with a clear message, and an import takes only what the remaining quota allows and says how many codes were skipped and why
- The account screen turns red when the code count reaches or exceeds the plan limit and explains that the extra codes cannot sync (existing codes are never removed)
- A sync failure caused by the plan limit is now explained in plain words instead of a generic "sync error"
- In Hebrew the window titlebar is laid out right-to-left (title on the right, window buttons on the left) and switches instantly with the language

## [0.1.21] - 2026-07-28
### he
- תגית הסנכרון בכותרת מציגה "מסונכרן" בלבד, וזמן הסנכרון האחרון מופיע מתחתיה בסגנון "לפני רגע" / "אתמול" ומתעדכן לבד
- מסך ההגדרות מציג בתחתיתו את מספר הגרסה וסוג ההתקנה (נייד או מותקן)
- תוקן: ההקלדה האוטומטית זוכרת לאיזה חלון להקליד, כך שהקוד נכנס לתוכנה שהייתה פתוחה ולא לחלון של קוד שש; אם אין חלון מתאים הקוד מועתק במקום
- ההקלדה האוטומטית כבר לא מקפיאה את החלון לרגע בזמן ההקלדה
### en
- The header sync chip now shows just "Synced", with the last sync time under it as "just now" / "yesterday", refreshing on its own
- Settings shows the version number and the installation type (portable or installed) at the bottom of the screen
- Fixed: auto-type now remembers which window to type into, so the code goes to the app you were using instead of Code Shesh itself; with no such window the code is copied instead
- Auto-type no longer freezes the window for a moment while it types

## [0.1.20] - 2026-07-28
### he
- חמשת כפתורי הפעולה עברו לשורת החיפוש, כך שבשורה העליונה הכותרת כבר לא נשברת לשתי שורות ומצב הסנכרון מוצג במלואו.
### en
- The five action buttons moved into the search row, so the top row no longer breaks the title onto two lines and the sync status is shown in full.

## [0.1.19] - 2026-07-28
### he
- ניסיון
### en
- Test

## [0.1.18] - 2026-07-27
### he
- התיקייה הניידת מכילה עכשיו רק את קובץ הכספת ויומן העדכונים. תיקיית webview וקובץ install.json שהיו לידה נמחקים אוטומטית בהפעלה הראשונה.
- מזהה ההתקנה ומכסת דחיות העדכון נשמרים עכשיו בתוך קובץ הכספת עצמו, בלי קובץ נוסף; ההתקנה שלך נשארת אותה התקנה ברשימת החיבורים.
- ההגדרות (שפה, ערכת נושא, נעילה, קיצור מקלדת) חוזרות להיות משותפות לכל העותקים במחשב. בעותק נייד ההגדרות יתאפסו פעם אחת בהפעלה הראשונה של הגרסה הזו.
### en
- A portable folder now holds only the vault file and the update log. The `webview` folder and `install.json` that used to sit beside them are removed automatically on first launch.
- The installation id and the update-postponement budget are now kept inside the vault file itself, with no extra file; your installation stays the same entry in the connections list.
- Settings (language, theme, lock, hotkey) are shared by every copy on the computer again. A portable copy's settings reset once, on the first launch of this version.

## [0.1.17] - 2026-07-27
### he
- ניתוק המחשב מהאתר נקלט עכשיו מיד באפליקציה (עד כדקה וחצי, גם כשהחלון ממוזער והמשתמש לא נוגע בכלום), והקודים של החשבון נמחקים מהמחשב אוטומטית.
- ניתוק חשבון מתוך האפליקציה מנתק רק את המחשב הזה. קודם הוא ניתק את כל המחשבים המחוברים לחשבון.
- ניתוק מתוך האפליקציה גם מסיר מיד את הקודים של החשבון מהמחשב, בדיוק כמו ניתוק מהאתר. הקודים המקומיים נשארים.
- שני עותקים ניידים (portable) בשתי תיקיות שונות הם עכשיו שני מחשבים נפרדים ברשימת החיבורים. קודם שניהם קיבלו את אותו מזהה התקנה והאתר הציג חיבור אחד.
- אפשר להריץ שני עותקים ניידים במקביל. קודם הפעלת העותק השני רק החזירה את החלון של הראשון.
- לעותק נייד יש עכשיו הגדרות משלו (שפה, נעילה, קיצור מקלדת) בתוך התיקייה שלו, במקום להיות משותפות לכל העותקים במחשב.
- העתקת תיקייה של עותק נייד למקום אחר יוצרת התקנה חדשה עם מזהה משלה; החלפת אות כונן (למשל דיסק־און־קי) לא נחשבת העתקה.
- כשגרסה כבר אינה נתמכת אפשר לדחות את העדכון עד 3 פעמים בכפתור "דלג", והכפתור מציג כמה דחיות נשארו. בפעם הרביעית האפליקציה נחסמת עד לעדכון.
- מסך החסימה מציג עכשיו גם מה כולל העדכון הנדרש.
- בדיקת העדכונים והסנכרון האוטומטי ממשיכים לרוץ בזמן גם כשהחלון ממוזער למגש המערכת.
### en
- A computer disconnected from the website is now noticed by the app within about a minute and a half (with the window minimised and nobody touching it), and the account's codes are removed from that computer automatically.
- Disconnecting the account from inside the app now disconnects only this computer. It used to disconnect every computer linked to the account.
- Disconnecting from inside the app also removes the account's codes from this computer immediately, exactly like disconnecting from the website. Locally created codes stay.
- Two portable copies in two different folders are now two separate computers in the connections list. Before, both reported the same install id and the website showed a single connection.
- Two portable copies can now run at the same time. Launching the second one used to just bring the first one's window back.
- A portable copy now keeps its own settings (language, lock, hotkey) inside its own folder instead of sharing them with every copy on the computer.
- Copying a portable folder elsewhere creates a new installation with its own id; changing drive letter (a USB stick, say) does not count as a copy.
- When a version is no longer supported the update can be postponed up to 3 times with a "Skip" button that shows how many are left. The fourth time, the app is blocked until it is updated.
- The blocking screen now also shows what the required update contains.
- Update checks and background sync keep running on time while the window sits minimised in the tray.

## [0.1.16] - 2026-07-27
### he
- ניסיון
### en
- Test

## [0.1.15] - 2026-07-27
### he
- קודים ששמם מכיל סוגריים, למשל "Bitwarden (Globex) (mail@example.com)", מתחלקים עכשיו נכון לשם ולחשבון. קודם הם נשארו שורה אחת ארוכה והחשבון נשאר ריק.
- שינוי החשבון בקוד כזה מסתנכרן עכשיו לאתר בלי לפגוע בסוגריים שבשם.
- לחלון החיפוש המהיר יש עכשיו פינות מעוגלות במקום פינות מרובעות.
- הגדרות: כתובת המייל ושורת מצב הסנכרון מיושרות עכשיו לימין בעברית.
- חדש: בחירה מרובה של קודים, כמו באתר. נכנסים בלחיצה ארוכה, בלחיצה ימנית על קוד או בכפתור "בחירה מרובה" שליד החיפוש.
- בבחירה מרובה מופיע סרגל תחתון עם מספר הפריטים שנבחרו, "בחר הכל", "נקה בחירה" ומחיקה של כל מה שנבחר.
- אפשר לשייך את כל הקודים שנבחרו לתיקייה, או להסיר אותם מכל התיקיות, בפעולה אחת.
- בחשבון מקושר אפשר גם לצרף או לנתק את כל הקודים שנבחרו ממספר טלפון, ישירות מהסרגל.
- קיצורי מקלדת בבחירה מרובה: Ctrl+A לבחירת הכל, Delete למחיקת הנבחרים, Esc ליציאה.
- חלון הייצוא זהה עכשיו לזה שבאתר: אזהרה אדומה, אישור חובה בתיבת סימון, ובחירת פורמט בין JSON, TXT ו-CSV. כפתור הייצוא נפתח רק אחרי סימון האישור והזנת סיסמת הכספת.
- חלון הייבוא זהה עכשיו לזה שבאתר: בוחרים מאיפה מייבאים מתוך רשת לוגואים (Google Authenticator, Aegis, Ente Auth, 2FAS, andOTP, Bitwarden, Raivo OTP, LastPass, קוד שש וטקסט חופשי), ומקבלים הוראות ייצוא לכל אפליקציה.
- לפני הייבוא מוצגת טבלת תצוגה מקדימה עם שם, חשבון, מפתח ותיקיות, אפשר לבחור מה לייבא ולדלג על כפילויות.
- ייבוא מ-Google Authenticator עובד גם מתמונת QR שנבחרת מהמחשב, מהדבקה של תמונה (Ctrl+V) או מסריקת המסכים.
- תגיות (Tags) של Ente Auth הופכות אוטומטית לתיקיות בכספת, בדיוק כמו באתר.
- קבצי גיבוי עוברים עכשיו בשני הכיוונים בין האתר לאפליקציה, כולל שמות הקודים. קובץ שיוצא מהאתר נכנס לאפליקציה עם השמות המקוריים.
### en
- Codes whose name contains parentheses, e.g. "Bitwarden (Globex) (mail@example.com)", now split correctly into name and account. Before, they stayed one long line with an empty account.
- Changing the account on such a code now syncs to the website without damaging the parentheses in its name.
- The quick search window now has rounded corners instead of square ones.
- Settings: the e-mail address and the sync status line are now right-aligned in Hebrew.
- New: multi-select for codes, just like on the website. Enter it with a long press, a right-click on a code, or the "Select multiple" button next to the search box.
- While selecting, a bottom bar shows how many items are picked, with "Select all", "Clear" and a delete action for everything selected.
- Assign every selected code to a folder, or remove them from all folders, in one action.
- With a linked account you can also attach or detach all the selected codes from a phone number straight from the bar.
- Keyboard shortcuts while selecting: Ctrl+A selects all, Delete removes the selected codes, Esc leaves selection mode.
- The export window now matches the website's: a red warning, a mandatory acknowledgment tick box, and a choice of JSON, TXT or CSV. The export button unlocks only once the box is ticked and the vault password is typed.
- The import window now matches the website's: pick where you are coming from in a grid of app logos (Google Authenticator, Aegis, Ente Auth, 2FAS, andOTP, Bitwarden, Raivo OTP, LastPass, Code Shesh and plain text), each with its own export instructions.
- Before anything is added you get a preview table with name, account, key and folders, so you can choose what to import and skip duplicates.
- Importing from Google Authenticator also works from a QR image on your computer, a pasted image (Ctrl+V) or a scan of your screens.
- Ente Auth tags are turned into vault folders automatically, exactly like on the website.
- Backup files now move both ways between the website and the app, names included. A file exported from the website imports with its original code names.

## [0.1.14] - 2026-07-27
### he
- תוקן: לחיצה על "עדכן" בגרסה הניידת לא עשתה כלום. האפליקציה מתקינה עכשיו את העדכון בעצמה ונפתחת מחדש בגרסה החדשה.
- חלון החיפוש המהיר הוגדל מעט, כך שכל שורה מוצגת במלואה.
- לכל שורה בחלון החיפוש המהיר נוסף טיימר עגול עם השניות שנותרו עד להחלפת הקוד.
- פס הגלילה בחלון החיפוש המהיר נראה עכשיו בבירור כשיש עוד תוצאות.
- בשדות סיסמה נשארה רק "עין" אחת לחשיפת הסיסמה, במקום שתיים.
- הגדרות: "סנכרן עכשיו" ו"נתק חשבון" עברו לכרטיס החשבון שבראש המסך, וקטגוריית "חשבון" הוסרה.
- קודים שמסונכרנים מהחשבון מוצגים עכשיו כמו באתר: שם השירות בגדול והחשבון בשורה קטנה מתחתיו, במקום שם אחד ארוך עם סוגריים.
### en
- Fixed: clicking "Update" in the portable edition did nothing. The app now installs the update itself and reopens on the new version.
- The quick search window is slightly larger, so every row is shown in full.
- Each quick-search row now has a ring timer with the seconds left before the code changes.
- The quick search window's scrollbar is now clearly visible when there is more to see.
- Password fields now show a single reveal eye instead of two.
- Settings: "Sync now" and "Disconnect" moved onto the account card at the top of the screen, and the "Account" section is gone.
- Codes synced from your account now look like they do on the website: the service name large, with the account on a small line underneath, instead of one long name in parentheses.

## [0.1.10] - 2026-07-27
### he
- תוקן: שינוי שם תיקייה נשמר ומסתנכרן עם החשבון.
- תוקן: מחיקת תיקייה עובדת ונמחקת גם בחשבון; הקודים שבתוכה נשארים ועוברים ל"הכל".
- כפתור "הדבק" כבר לא מבקש הרשאת דפדפן ללוח ההעתקה.
- חלון החיפוש המהיר נגלל כשיש הרבה תוצאות, וגם מקשי החיצים גוללים אליהן.
- הגדרות > חשבון: "סנכרן עכשיו" ו"נתק חשבון" הפכו לשני כפתורי אייקון על שורת החשבון.
- מסך ההגדרות נפתח תמיד כשכל הקטגוריות סגורות, בלי לזכור את הקטגוריה האחרונה.
- הגדרות הנתונים האנונימיים מגיעות מהשרת, כך שאפשר לעדכן אותן בלי גרסה חדשה.
### en
- Fixed: renaming a folder now sticks and syncs to your account.
- Fixed: deleting a folder now works and removes it from your account too; codes inside are kept and move to "All".
- The "Paste" button no longer triggers the browser clipboard permission prompt.
- The quick search window now scrolls when there are many results, and the arrow keys scroll with it.
- Settings > Account: "Sync now" and "Disconnect" are now two icon buttons on the account row.
- Settings always opens with every section collapsed instead of reopening the last one.
- Anonymous usage settings now come from the server, so they can change without a new version.

## [0.1.7] - 2026-07-27
### he
- גרסת תחזוקה: בנייה מחדש ואימות מסלול ההפצה מקצה לקצה.
### en
- Maintenance release: rebuilt and verified the end-to-end distribution path.

## [0.1.6] - 2026-07-26
### he
- רענון עיצוב רחב במסכי הקודים, ההגדרות והחשבון.
- תרגומים מלאים ומדויקים יותר בעברית ובאנגלית, כולל הודעות שגיאה.
- שיפורי נגישות וקריאות: ניגודיות, מרווחים והתנהגות בכיוון ימין-לשמאל.
- הורדות הגרסאות עברו לאחסון ייעודי, עם ספירת הורדות מדויקת.
### en
- Broad visual refresh of the codes, settings and account screens.
- Fuller, more accurate Hebrew and English translations, error messages included.
- Accessibility and readability work: contrast, spacing and RTL behaviour.
- Release downloads moved to dedicated storage, with accurate download counts.

## [0.1.5] - 2026-07-26
### he
- חלון גישה מהירה חדש: מקש קיצור גלובלי פותח חיפוש קטן והעתקת קוד בלי לפתוח את האפליקציה.
- אפשר לבחור ערוץ עדכונים - יציב או בטא.
- העדכונים נמשכים מהשרת שאליו האפליקציה מקושרת, ולא רק מהאתר הראשי.
- סנכרון החשבון משכתב: מיזוג לפי העדכני ביותר, כולל מחיקות מהשרת.
### en
- New quick-access window: a global hotkey opens a small search-and-copy palette without opening the app.
- Update channel is now selectable - stable or beta.
- Updates are fetched from the server the app is linked to, not only the main site.
- Account sync rewritten: last-write-wins merge, including server-side deletions.

## [0.1.4] - 2026-07-26
### he
- הגרסה הניידת מתעדכנת עכשיו בעצמה, עם אימות חתימה כפול לפני החלפת הקובץ.
- החלפת הקובץ רצה ברקע בלי חלון שחור מהבהב, ולא נתקעת יותר.
- עדכון שנקטע באמצע מתוקן אוטומטית בהפעלה הבאה, בלי לשבור את ההתקנה.
- נוסף יומן עדכונים (update.log) לאבחון תקלות.
### en
- The portable build now updates itself, with a second signature check before the swap.
- The file swap runs in the background with no flashing console window, and no longer hangs.
- An interrupted update repairs itself on the next launch instead of breaking the install.
- Added an update log (update.log) for diagnosing failures.

## [0.1.3] - 2026-07-26
### he
- תיקון קצר בעקבות 0.1.2.
### en
- Small follow-up fix on top of 0.1.2.

## [0.1.2] - 2026-07-26
### he
- הקשחת אימות החתימה של קבצים שהורדו לפני התקנתם.
- זיהוי גרסת מערכת ההפעלה מדויק יותר בפרטי המכשיר ובדוחות הקריסה.
- טיפול אמין יותר בארכיוני ZIP בתהליך העדכון.
### en
- Hardened signature verification of downloaded artifacts before they are installed.
- More accurate OS version detection in device details and crash reports.
- More reliable ZIP handling in the update flow.

## [0.1.1] - 2026-07-26
### he
- גרסת בנייה: אימות מסלול העדכון האוטומטי מגרסה לגרסה. אין שינוי בתפקוד.
### en
- Build release: verified the version-to-version auto-update path. No functional change.

## [0.1.0] - 2026-07-26
### he
- גרסה ראשונה של אפליקציית שולחן העבודה לחלונות.
- כספת מוצפנת מקומית לקודים ולסיסמאות (AES-256-GCM עם Argon2id), נעילה אוטומטית וניקוי לוח אוטומטי.
- קישור לחשבון Code Shesh, סנכרון, ניהול מכשירים מרובים וניהול PIN לטלפונים.
- ייבוא וייצוא: קבצי otpauth, Google Authenticator, Aegis, 2FAS, LastPass, Bitwarden ו-CSV, וסריקת QR מהמסך, מקובץ או מהלוח.
- אייקון במגש המערכת, מקש קיצור גלובלי והקלדה אוטומטית של הקוד הפעיל.
- שני מצבי התקנה: רגיל או נייד, ועדכונים אוטומטיים חתומים.
### en
- First release of the Windows desktop app.
- Local encrypted vault for codes and passwords (AES-256-GCM with Argon2id), auto-lock and automatic clipboard clearing.
- Links to a Code Shesh account: sync, multi-device management and per-phone PIN management.
- Import and export: otpauth files, Google Authenticator, Aegis, 2FAS, LastPass, Bitwarden and CSV, plus QR scanning from the screen, a file or the clipboard.
- System tray icon, a global hotkey and auto-typing of the active code.
- Two install modes - regular or portable - and signed automatic updates.
