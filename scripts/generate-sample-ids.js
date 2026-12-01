import fs from "fs";
import path from "path";
import sharp from "sharp";

const SAMPLES_DIR = path.resolve(process.cwd(), "docs", "samples");

if (!fs.existsSync(SAMPLES_DIR)) {
  fs.mkdirSync(SAMPLES_DIR, { recursive: true });
}

// 1. Passport Front SVG (TD3 MRZ)
const passportSvg = `
<svg width="1000" height="700" xmlns="http://www.w3.org/2000/svg">
  <rect width="1000" height="700" fill="#1b2a47"/>
  <rect x="25" y="25" width="950" height="650" rx="15" fill="#fdfcf7" stroke="#b08d57" stroke-width="6"/>
  
  <!-- Header -->
  <text x="500" y="75" font-family="Arial, sans-serif" font-size="24" font-weight="bold" fill="#1b2a47" text-anchor="middle">REPUBLIC OF INDIA / भारत गणराज्य</text>
  <text x="500" y="105" font-family="Arial, sans-serif" font-size="20" font-weight="bold" fill="#b08d57" text-anchor="middle">PASSPORT / पासपोर्ट</text>

  <!-- Photo Box -->
  <rect x="60" y="130" width="220" height="280" fill="#d0d7de" stroke="#1b2a47" stroke-width="2"/>
  <text x="170" y="280" font-family="Arial, sans-serif" font-size="16" fill="#57606a" text-anchor="middle">[GUEST PHOTO]</text>

  <!-- Details -->
  <g font-family="Arial, sans-serif" font-size="15" fill="#1b2a47">
    <text x="320" y="150" font-size="12" fill="#6e7781">Type / प्रकार</text>
    <text x="320" y="170" font-weight="bold">P</text>

    <text x="450" y="150" font-size="12" fill="#6e7781">Country Code / देश कोड</text>
    <text x="450" y="170" font-weight="bold">IND</text>

    <text x="650" y="150" font-size="12" fill="#6e7781">Passport No. / पासपोर्ट नं.</text>
    <text x="650" y="170" font-weight="bold" font-size="18" fill="#a40e26">Z88991122</text>

    <text x="320" y="210" font-size="12" fill="#6e7781">Given Name / दिया गया नाम</text>
    <text x="320" y="235" font-weight="bold" font-size="18">DAVID</text>

    <text x="320" y="270" font-size="12" fill="#6e7781">Surname / उपनाम</text>
    <text x="320" y="295" font-weight="bold" font-size="18">MILLER</text>

    <text x="320" y="330" font-size="12" fill="#6e7781">Nationality / राष्ट्रीयता</text>
    <text x="320" y="350" font-weight="bold">INDIAN</text>

    <text x="500" y="330" font-size="12" fill="#6e7781">Sex / लिंग</text>
    <text x="500" y="350" font-weight="bold">M</text>

    <text x="650" y="330" font-size="12" fill="#6e7781">Date of Birth / जन्म तिथि</text>
    <text x="650" y="350" font-weight="bold">11/02/1982</text>

    <text x="320" y="390" font-size="12" fill="#6e7781">Date of Expiry / समाप्ति तिथि</text>
    <text x="320" y="410" font-weight="bold">11/02/2032</text>
  </g>

  <!-- MRZ Zone Background -->
  <rect x="40" y="520" width="920" height="130" fill="#f6f8fa" stroke="#d0d7de" stroke-width="1"/>
  
  <!-- MRZ OCR-B Style Lines -->
  <!-- Line 1: P<INDMILLER<<DAVID<<<<<<<<<<<<<<<<<<<<<<<<<< -->
  <!-- Line 2: Z889911224IND8202118M3202115<<<<<<<<<<<<<<06 -->
  <text x="60" y="570" font-family="Courier New, monospace" font-size="28" font-weight="bold" fill="#000000" letter-spacing="4">P&lt;INDMILLER&lt;&lt;DAVID&lt;&lt;&lt;&lt;&lt;&lt;&lt;&lt;&lt;&lt;&lt;&lt;&lt;&lt;&lt;&lt;&lt;&lt;&lt;&lt;&lt;&lt;&lt;&lt;&lt;&lt;</text>
  <text x="60" y="620" font-family="Courier New, monospace" font-size="28" font-weight="bold" fill="#000000" letter-spacing="4">Z889911224IND8202118M3202115&lt;&lt;&lt;&lt;&lt;&lt;&lt;&lt;&lt;&lt;&lt;&lt;&lt;&lt;06</text>
</svg>
`;

// 2. Indian Driving Licence SVG
const dlSvg = `
<svg width="856" height="540" xmlns="http://www.w3.org/2000/svg">
  <rect width="856" height="540" fill="#f0f4f8"/>
  <rect x="20" y="20" width="816" height="500" rx="12" fill="#ffffff" stroke="#1d4ed8" stroke-width="4"/>
  
  <!-- Header -->
  <rect x="20" y="20" width="816" height="70" rx="12" fill="#1e3a8a"/>
  <text x="428" y="50" font-family="Arial, sans-serif" font-size="20" font-weight="bold" fill="#ffffff" text-anchor="middle">UNION OF INDIA DRIVING LICENCE</text>
  <text x="428" y="75" font-family="Arial, sans-serif" font-size="14" fill="#93c5fd" text-anchor="middle">TRANSPORT DEPARTMENT, WEST BENGAL</text>

  <!-- Photo Box -->
  <rect x="50" y="110" width="160" height="200" fill="#e2e8f0" stroke="#64748b" stroke-width="2"/>
  <text x="130" y="215" font-family="Arial, sans-serif" font-size="14" fill="#64748b" text-anchor="middle">PHOTO</text>

  <!-- Details -->
  <g font-family="Arial, sans-serif" font-size="16" fill="#0f172a">
    <text x="240" y="130" font-size="13" fill="#64748b">DL No. / लाइसेंस संख्या</text>
    <text x="240" y="155" font-weight="bold" font-size="20" fill="#1e3a8a">DL-WB-0420110001823</text>

    <text x="240" y="195" font-size="13" fill="#64748b">Name / नाम</text>
    <text x="240" y="220" font-weight="bold" font-size="18">RAHUL SEN</text>

    <text x="240" y="260" font-size="13" fill="#64748b">Date of Birth / जन्म तिथि</text>
    <text x="240" y="285" font-weight="bold" font-size="18">14/05/1990</text>

    <text x="500" y="260" font-size="13" fill="#64748b">Blood Group</text>
    <text x="500" y="285" font-weight="bold" font-size="18">O+ve</text>

    <text x="240" y="325" font-size="13" fill="#64748b">Father's Name / पिता का नाम</text>
    <text x="240" y="350" font-weight="bold">SUBHASH SEN</text>

    <text x="50" y="390" font-size="13" fill="#64748b">Address / पता</text>
    <text x="50" y="415" font-size="15">SALT LAKE SECTOR V, KOLKATA, WB 700091</text>
  </g>
</svg>
`;

// 3. Indian Voter ID (EPIC) SVG
const voterSvg = `
<svg width="856" height="540" xmlns="http://www.w3.org/2000/svg">
  <rect width="856" height="540" fill="#fdf8f6"/>
  <rect x="20" y="20" width="816" height="500" rx="12" fill="#ffffff" stroke="#c2410c" stroke-width="4"/>
  
  <!-- Header -->
  <rect x="20" y="20" width="816" height="70" rx="12" fill="#9a3412"/>
  <text x="428" y="50" font-family="Arial, sans-serif" font-size="20" font-weight="bold" fill="#ffffff" text-anchor="middle">ELECTION COMMISSION OF INDIA</text>
  <text x="428" y="75" font-family="Arial, sans-serif" font-size="14" fill="#ffedd5" text-anchor="middle">ELECTOR PHOTO IDENTITY CARD / भारत निर्वाचन आयोग</text>

  <!-- Photo Box -->
  <rect x="50" y="110" width="160" height="200" fill="#fed7aa" stroke="#c2410c" stroke-width="2"/>
  <text x="130" y="215" font-family="Arial, sans-serif" font-size="14" fill="#9a3412" text-anchor="middle">PHOTO</text>

  <!-- Details -->
  <g font-family="Arial, sans-serif" font-size="16" fill="#1c1917">
    <text x="240" y="130" font-size="13" fill="#78716c">EPIC NO / पहचान पत्र सं.</text>
    <text x="240" y="155" font-weight="bold" font-size="22" fill="#c2410c">WBZ1234567</text>

    <text x="240" y="200" font-size="13" fill="#78716c">Elector's Name / निर्वाचक का नाम</text>
    <text x="240" y="225" font-weight="bold" font-size="20">ANITA ROY</text>

    <text x="240" y="270" font-size="13" fill="#78716c">Date of Birth / जन्म तिथि</text>
    <text x="240" y="295" font-weight="bold" font-size="18">22/08/1995</text>

    <text x="500" y="270" font-size="13" fill="#78716c">Gender / लिंग</text>
    <text x="500" y="295" font-weight="bold" font-size="18">Female</text>

    <text x="240" y="340" font-size="13" fill="#78716c">Father's Name / पिता का नाम</text>
    <text x="240" y="365" font-weight="bold">ALOK ROY</text>
  </g>
</svg>
`;

// 4. PAN Card SVG
const panSvg = `
<svg width="856" height="540" xmlns="http://www.w3.org/2000/svg">
  <rect width="856" height="540" fill="#ecfeff"/>
  <rect x="20" y="20" width="816" height="500" rx="12" fill="#ffffff" stroke="#0e7490" stroke-width="4"/>
  
  <!-- Header -->
  <rect x="20" y="20" width="816" height="70" rx="12" fill="#155e75"/>
  <text x="428" y="50" font-family="Arial, sans-serif" font-size="19" font-weight="bold" fill="#ffffff" text-anchor="middle">INCOME TAX DEPARTMENT / आयकर विभाग</text>
  <text x="428" y="75" font-family="Arial, sans-serif" font-size="14" fill="#cffafe" text-anchor="middle">GOVT. OF INDIA / भारत सरकार</text>

  <!-- Photo Box -->
  <rect x="50" y="110" width="160" height="200" fill="#cffafe" stroke="#0e7490" stroke-width="2"/>
  <text x="130" y="215" font-family="Arial, sans-serif" font-size="14" fill="#155e75" text-anchor="middle">PHOTO</text>

  <!-- Details -->
  <g font-family="Arial, sans-serif" font-size="16" fill="#082f49">
    <text x="240" y="125" font-size="13" fill="#64748b">Permanent Account Number Card / स्थायी लेखा संख्या कार्ड</text>
    <text x="240" y="155" font-weight="bold" font-size="24" fill="#0e7490" letter-spacing="2">ABCDE1234F</text>

    <text x="240" y="200" font-size="13" fill="#64748b">Name / नाम</text>
    <text x="240" y="225" font-weight="bold" font-size="19">IMRAN KHAN</text>

    <text x="240" y="270" font-size="13" fill="#64748b">Father's Name / पिता का नाम</text>
    <text x="240" y="295" font-weight="bold" font-size="17">SALIM KHAN</text>

    <text x="240" y="340" font-size="13" fill="#64748b">Date of Birth / जन्म की तारीख</text>
    <text x="240" y="365" font-weight="bold" font-size="18">03/11/1983</text>
  </g>
</svg>
`;

// 5. Aadhaar Card SVG (For Rejection Gate Test)
const aadhaarSvg = `
<svg width="856" height="540" xmlns="http://www.w3.org/2000/svg">
  <rect width="856" height="540" fill="#fffbeb"/>
  <rect x="20" y="20" width="816" height="500" rx="12" fill="#ffffff" stroke="#b45309" stroke-width="4"/>
  
  <!-- Header -->
  <rect x="20" y="20" width="816" height="70" rx="12" fill="#78350f"/>
  <text x="428" y="50" font-family="Arial, sans-serif" font-size="18" font-weight="bold" fill="#ffffff" text-anchor="middle">Unique Identification Authority of India</text>
  <text x="428" y="75" font-family="Arial, sans-serif" font-size="14" fill="#fde68a" text-anchor="middle">Government of India / आधार - आम आदमी का अधिकार</text>

  <!-- Photo Box -->
  <rect x="50" y="110" width="160" height="200" fill="#fef3c7" stroke="#b45309" stroke-width="2"/>
  <text x="130" y="215" font-family="Arial, sans-serif" font-size="14" fill="#78350f" text-anchor="middle">PHOTO</text>

  <!-- Details -->
  <g font-family="Arial, sans-serif" font-size="16" fill="#451a03">
    <text x="240" y="130" font-size="13" fill="#78716c">Name / नाम</text>
    <text x="240" y="155" font-weight="bold" font-size="20">Suresh Kumar</text>

    <text x="240" y="200" font-size="13" fill="#78716c">DOB: 12/04/1992</text>
    <text x="240" y="235" font-size="15">Gender: Male / पुरुष</text>

    <!-- 12-Digit Spaced Aadhaar Number -->
    <rect x="220" y="320" width="460" height="60" rx="8" fill="#fef3c7" stroke="#b45309" stroke-width="1"/>
    <text x="450" y="360" font-family="Courier New, monospace" font-size="28" font-weight="bold" fill="#9a3412" text-anchor="middle" letter-spacing="4">5432 1098 7654</text>
  </g>
</svg>
`;

async function main() {
  console.log("Generating benchmark ID sample images in docs/samples/ ...");

  // 1. Passport Front (Good)
  await sharp(Buffer.from(passportSvg))
    .jpeg({ quality: 95 })
    .toFile(path.join(SAMPLES_DIR, "passport_front_good.jpg"));

  // 2. Passport Front (Poor Lighting / Low Contrast)
  await sharp(Buffer.from(passportSvg))
    .modulate({ brightness: 0.65, saturation: 0.7 })
    .jpeg({ quality: 80 })
    .toFile(path.join(SAMPLES_DIR, "passport_front_poor_lighting.jpg"));

  // 3. Driving Licence Front (Good)
  await sharp(Buffer.from(dlSvg))
    .jpeg({ quality: 95 })
    .toFile(path.join(SAMPLES_DIR, "driving_licence_front_good.jpg"));

  // 4. Driving Licence Back
  await sharp(Buffer.from(dlSvg))
    .rotate(90)
    .jpeg({ quality: 90 })
    .toFile(path.join(SAMPLES_DIR, "driving_licence_back_good.jpg"));

  // 5. Voter ID Front (Good)
  await sharp(Buffer.from(voterSvg))
    .jpeg({ quality: 95 })
    .toFile(path.join(SAMPLES_DIR, "voter_id_front_good.jpg"));

  // 6. PAN Card Front (Good)
  await sharp(Buffer.from(panSvg))
    .jpeg({ quality: 95 })
    .toFile(path.join(SAMPLES_DIR, "pan_card_front_good.jpg"));

  // 7. PAN Card Front (Glare)
  // Overlay white radial gradient glare patch
  const glarePatch = Buffer.from(`
    <svg width="856" height="540">
      <circle cx="500" cy="220" r="160" fill="white" opacity="0.85" filter="blur(20px)"/>
    </svg>
  `);
  await sharp(Buffer.from(panSvg))
    .composite([{ input: glarePatch }])
    .jpeg({ quality: 85 })
    .toFile(path.join(SAMPLES_DIR, "pan_card_front_glare.jpg"));

  // 8. Aadhaar Card (For Rejection Gate)
  await sharp(Buffer.from(aadhaarSvg))
    .jpeg({ quality: 95 })
    .toFile(path.join(SAMPLES_DIR, "aadhaar_card_front.jpg"));

  // Write sample-index.json
  const sampleIndex = [
    {
      fileName: "passport_front_good.jpg",
      documentType: "passport",
      expectedName: "DAVID MILLER",
      expectedDob: "11/02/1982",
      expectedIdNumber: "Z88991122",
      expectedNationality: "Indian",
      expectedSex: "Male",
      conditionNotes: "Standard lighting, high resolution"
    },
    {
      fileName: "passport_front_poor_lighting.jpg",
      documentType: "passport",
      expectedName: "DAVID MILLER",
      expectedDob: "11/02/1982",
      expectedIdNumber: "Z88991122",
      expectedNationality: "Indian",
      expectedSex: "Male",
      conditionNotes: "Simulated low-contrast lighting"
    },
    {
      fileName: "driving_licence_front_good.jpg",
      documentType: "driving_licence",
      expectedName: "RAHUL SEN",
      expectedDob: "14/05/1990",
      expectedIdNumber: "DL-WB-0420110001823",
      conditionNotes: "Standard lighting, front side"
    },
    {
      fileName: "driving_licence_back_good.jpg",
      documentType: "driving_licence",
      expectedName: "RAHUL SEN",
      conditionNotes: "Rotated 90 degrees back side"
    },
    {
      fileName: "voter_id_front_good.jpg",
      documentType: "voter_id",
      expectedName: "ANITA ROY",
      expectedDob: "22/08/1995",
      expectedIdNumber: "WBZ1234567",
      conditionNotes: "Standard lighting, front side"
    },
    {
      fileName: "pan_card_front_good.jpg",
      documentType: "pan",
      expectedName: "IMRAN KHAN",
      expectedDob: "03/11/1983",
      expectedIdNumber: "ABCDE1234F",
      conditionNotes: "Standard lighting, front side"
    },
    {
      fileName: "pan_card_front_glare.jpg",
      documentType: "pan",
      expectedName: "IMRAN KHAN",
      expectedDob: "03/11/1983",
      expectedIdNumber: "ABCDE1234F",
      conditionNotes: "High specular glare over card body"
    },
    {
      fileName: "aadhaar_card_front.jpg",
      documentType: "aadhaar_blocked",
      shouldBlockAadhaar: true,
      conditionNotes: "Aadhaar Card (must be blocked by policy)"
    }
  ];

  fs.writeFileSync(
    path.join(SAMPLES_DIR, "sample-index.json"),
    JSON.stringify(sampleIndex, null, 2),
    "utf-8"
  );

  console.log("Samples generated successfully in docs/samples/!");
}

main().catch(err => {
  console.error("Failed to generate sample images:", err);
  process.exit(1);
});
