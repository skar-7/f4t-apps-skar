// Install in a Google Apps Script project bound to a private spreadsheet.
function doPost(e) {
  const events = ['open', 'played', 'seat', 'participation', 'match_start', 'match_end', 'match_aborted'];
  const event = e.postData.contents;
  if (!events.includes(event)) return ContentService.createTextOutput('Invalid event');
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const book = SpreadsheetApp.getActiveSpreadsheet();
    const sheet = book.getSheetByName('CodeGames usage') || book.insertSheet('CodeGames usage');
    if (!sheet.getLastRow()) sheet.appendRow(['Time (IST)', 'Event']);
    sheet.appendRow([Utilities.formatDate(new Date(), 'Asia/Kolkata', 'yyyy-MM-dd HH:mm:ss'), event]);
    SpreadsheetApp.flush();
  } finally {
    lock.releaseLock();
  }
  return ContentService.createTextOutput('OK');
}
