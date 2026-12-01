const fs = require('fs');

let client = fs.readFileSync('apps/api/src/db/client.ts', 'utf-8');

const imp = `import { maskEmail } from "../modules/email/masking.util.js";
import { validateAndDetectEmailTypo } from "../modules/email/typo-detector.util.js";
import { renderCheckoutEmail } from "../modules/email/email-template.service.js";
import { mapInvoiceRecordToPrintData } from "../modules/printing/invoice-mapper.js";
import { renderInvoiceA4Html } from "../modules/printing/html-templates.js";
`;

if (!client.includes('import { maskEmail }')) {
  client = imp + client;
  fs.writeFileSync('apps/api/src/db/client.ts', client);
  console.log('Prepended email & printing imports');
}
