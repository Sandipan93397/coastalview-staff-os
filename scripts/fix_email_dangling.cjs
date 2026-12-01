const fs = require('fs');

let content = fs.readFileSync('apps/api/src/db/client.ts', 'utf8').replace(/\r\n/g, '\n');

const target = `  // ==========================================
  // EMAIL LOGS (s5521)
  // ==========================================
      hotelGstin: getVal("gstin", "19BDJPD6308M1Z9"),
      checkoutTime: getVal("checkout_time", "9:30 A.M."),
      logoUrl: "/coastal-view-logo.jpg",
      customerEmail: inv.customer_email || null,
      emailStatus: (this.getEmailLogsForRelatedId(inv.id).slice(-1)[0]?.status) || (inv.customer_email ? "queued" : "skipped")
    };
  }`;

const replacement = `  // ==========================================
  // EMAIL LOGS (s5521)
  // ==========================================`;

if (content.includes(target)) {
  content = content.replace(target, replacement);
  fs.writeFileSync('apps/api/src/db/client.ts', content, 'utf8');
  console.log('Successfully removed email logs dangling lines');
} else {
  console.log('Target not found');
}
