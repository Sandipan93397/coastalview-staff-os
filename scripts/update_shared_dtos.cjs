const fs = require('fs');

let shared = fs.readFileSync('packages/shared/src/index.ts', 'utf-8');

// 1. MenuItemDTO:
shared = shared.replace(
  'note?: string;',
  'note?: string;\n  description?: string;\n  isPricedByWeight?: boolean;'
);

// 2. MenuNoticeDTO:
shared = shared.replace(
  'enabled: boolean;',
  'enabled: boolean;\n  isEnabled?: boolean;'
);

// 3. BulkPricePreviewItemDTO:
shared = shared.replace(
  'newFinalPaise: number;',
  'newFinalPaise: number;\n  oldPricePaise?: number;\n  finalPriceWithTaxPaise?: number;'
);

// 4. MenuPriceHistoryDTO:
shared = shared.replace(
  'createdAt: string;',
  'createdAt: string;\n  changedAt?: string;\n  changedBy?: string;'
);

// 5. MenuCategoryDTO:
shared = shared.replace(
  'defaultTaxCategoryId?: string;',
  'defaultTaxCategoryId?: string;\n  defaultTaxCategory?: string;\n  defaultStation?: string;'
);

fs.writeFileSync('packages/shared/src/index.ts', shared);
console.log('Updated packages/shared/src/index.ts');
