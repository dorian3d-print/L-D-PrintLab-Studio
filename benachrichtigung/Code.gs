/**
 * L&D PrintLab Studio – E-Mail bei neuer Anfrage
 *
 * Läuft als Google Apps Script in deinem eigenen Google-Konto.
 * Die Website schickt nur die Anfragenummer. Das Skript prüft in der Datenbank,
 * ob es dazu wirklich eine frische Anfrage gibt, und schickt erst dann eine E-Mail.
 */
const EMPFAENGER = 'dorian3d-print@web.de';
const SEITE = 'https://dorian3d-print.github.io/L-D-PrintLab-Studio/#admin';
const DATENBANK = 'https://firestore.googleapis.com/v1/projects/ld-printlab-studio/databases/(default)/documents/order_status/';

function doPost(e) {
  const nummer = String((e && e.postData && e.postData.contents) || '').trim();
  if (/^LP-[A-Z2-9]{4}-[A-Z2-9]{4}$/.test(nummer)) benachrichtigen(nummer);
  return ContentService.createTextOutput('ok');
}

function benachrichtigen(nummer) {
  const sperre = LockService.getScriptLock();
  sperre.waitLock(20000);
  try {
    const merker = CacheService.getScriptCache();
    if (merker.get(nummer)) return; // Für diese Anfrage ging schon eine E-Mail raus.

    const antwort = UrlFetchApp.fetch(DATENBANK + nummer, { muteHttpExceptions: true });
    if (antwort.getResponseCode() !== 200) return;
    const felder = JSON.parse(antwort.getContentText()).fields || {};
    const wert = name => {
      const feld = felder[name] || {};
      return feld.stringValue || feld.integerValue || feld.doubleValue || '';
    };

    const alter = Date.now() - Number(wert('createdAt'));
    if (wert('status') !== 'Neu eingegangen' || !(alter < 60 * 60 * 1000)) return;

    const preis = wert('totalPrice') ? Number(wert('totalPrice')).toFixed(2).replace('.', ',') + ' €' : '';
    const groesse = wert('sizeName') && wert('sizeName') !== 'Standard' ? 'Größe: ' + wert('sizeName') : '';
    const text = [
      'Neue Anfrage #' + nummer,
      '',
      wert('qty') + 'x ' + wert('productTitle'),
      groesse,
      'Farbe: ' + wert('filamentName'),
      preis ? 'Gesamt: ' + preis : '',
      wert('modelUrl') ? 'Link: ' + wert('modelUrl') : '',
      '',
      'Name, Kontakt und Kommentar siehst du nach dem Login:',
      SEITE
    ].filter((zeile, i, alle) => zeile !== '' || alle[i - 1] !== '').join('\n');

    MailApp.sendEmail({
      to: EMPFAENGER,
      subject: 'Neue Anfrage: ' + wert('qty') + 'x ' + String(wert('productTitle')).replace(/\s+/g, ' ').slice(0, 80),
      body: text,
      name: 'L&D PrintLab Studio'
    });
    merker.put(nummer, '1', 6 * 60 * 60);
  } finally {
    sperre.releaseLock();
  }
}

/** Einmal von Hand ausführen: erteilt die Berechtigungen und schickt eine Test-E-Mail. */
function testMail() {
  UrlFetchApp.fetch(DATENBANK + 'TEST', { muteHttpExceptions: true });
  MailApp.sendEmail({
    to: EMPFAENGER,
    subject: 'Test: Benachrichtigung funktioniert',
    body: 'Wenn du das liest, bekommst du ab jetzt E-Mails bei neuen Anfragen.',
    name: 'L&D PrintLab Studio'
  });
}
