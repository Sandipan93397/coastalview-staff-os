import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { execSync } from "child_process";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, "..");
const toolsDir = path.join(rootDir, ".android-toolchain");
const downloadsDir = path.join(toolsDir, "downloads");

fs.mkdirSync(downloadsDir, { recursive: true });

async function downloadFile(url, destPath, label) {
  if (fs.existsSync(destPath) && fs.statSync(destPath).size > 1000000) {
    console.log(`[Cache Hit] ${label} already downloaded: ${destPath}`);
    return;
  }
  console.log(`[Download] Starting ${label} from: ${url}`);
  const response = await fetch(url, { redirect: "follow" });
  if (!response.ok) {
    throw new Error(`Failed to download ${label}: HTTP ${response.status} ${response.statusText}`);
  }
  const totalBytes = Number(response.headers.get("content-length")) || 0;
  const fileStream = fs.createWriteStream(destPath);
  let downloadedBytes = 0;
  let lastLoggedPct = -1;

  for await (const chunk of response.body) {
    fileStream.write(chunk);
    downloadedBytes += chunk.length;
    if (totalBytes > 0) {
      const pct = Math.floor((downloadedBytes / totalBytes) * 100);
      if (pct % 20 === 0 && pct !== lastLoggedPct) {
        lastLoggedPct = pct;
        const mb = (downloadedBytes / (1024 * 1024)).toFixed(1);
        const totalMb = (totalBytes / (1024 * 1024)).toFixed(1);
        console.log(`[Download] ${label}: ${pct}% (${mb} MB / ${totalMb} MB)`);
      }
    }
  }
  await new Promise((resolve, reject) => {
    fileStream.end((err) => (err ? reject(err) : resolve()));
  });
  console.log(`[Download] Finished ${label} -> ${(fs.statSync(destPath).size / (1024 * 1024)).toFixed(1)} MB`);
}

async function main() {
  console.log("=== Setting up Portable Android & JDK 17 Toolchain ===");
  console.log(`Toolchain directory: ${toolsDir}`);

  // 1. JDK 17
  const jdkZip = path.join(downloadsDir, "jdk17.zip");
  const jdkUrl = "https://github.com/adoptium/temurin17-binaries/releases/download/jdk-17.0.21.1%2B2/OpenJDK17U-jdk_x64_windows_hotspot_17.0.21.1_2.zip";
  await downloadFile(jdkUrl, jdkZip, "Eclipse Temurin JDK 17");

  const jdkTargetDir = path.join(toolsDir, "jdk-17");
  if (!fs.existsSync(jdkTargetDir) || !fs.existsSync(path.join(jdkTargetDir, "bin", "java.exe"))) {
    console.log("[Extract] Extracting JDK 17...");
    const tempExtract = path.join(toolsDir, "temp_jdk");
    fs.mkdirSync(tempExtract, { recursive: true });
    execSync(`tar -xf "${jdkZip}" -C "${tempExtract}"`, { stdio: "inherit" });
    const innerDirs = fs.readdirSync(tempExtract);
    const jdkInner = innerDirs.find((d) => d.startsWith("jdk-") || d.startsWith("jdk17"));
    if (jdkInner) {
      if (fs.existsSync(jdkTargetDir)) fs.rmSync(jdkTargetDir, { recursive: true, force: true });
      fs.renameSync(path.join(tempExtract, jdkInner), jdkTargetDir);
    }
    fs.rmSync(tempExtract, { recursive: true, force: true });
    console.log("[Extract] JDK 17 extracted successfully!");
  }

  // 2. Android Platform-Tools (adb, fastboot)
  const platformToolsZip = path.join(downloadsDir, "platform-tools.zip");
  const platformToolsUrl = "https://dl.google.com/android/repository/platform-tools-latest-windows.zip";
  await downloadFile(platformToolsUrl, platformToolsZip, "Android Platform-Tools");

  const sdkDir = path.join(toolsDir, "android-sdk");
  fs.mkdirSync(sdkDir, { recursive: true });

  const platformToolsTarget = path.join(sdkDir, "platform-tools");
  if (!fs.existsSync(platformToolsTarget) || !fs.existsSync(path.join(platformToolsTarget, "adb.exe"))) {
    console.log("[Extract] Extracting Platform-Tools...");
    execSync(`tar -xf "${platformToolsZip}" -C "${sdkDir}"`, { stdio: "inherit" });
    console.log("[Extract] Platform-Tools extracted successfully!");
  }

  // 3. Android Command-Line Tools (sdkmanager)
  const cmdlineToolsZip = path.join(downloadsDir, "commandlinetools.zip");
  const cmdlineToolsUrl = "https://dl.google.com/android/repository/commandlinetools-win-11076708_latest.zip";
  await downloadFile(cmdlineToolsUrl, cmdlineToolsZip, "Android Command-Line Tools");

  const cmdlineTargetDir = path.join(sdkDir, "cmdline-tools", "latest");
  if (!fs.existsSync(cmdlineTargetDir) || !fs.existsSync(path.join(cmdlineTargetDir, "bin", "sdkmanager.bat"))) {
    console.log("[Extract] Extracting Command-Line Tools...");
    const tempCmd = path.join(toolsDir, "temp_cmd");
    fs.mkdirSync(tempCmd, { recursive: true });
    execSync(`tar -xf "${cmdlineToolsZip}" -C "${tempCmd}"`, { stdio: "inherit" });
    const cmdInner = path.join(tempCmd, "cmdline-tools");
    fs.mkdirSync(path.join(sdkDir, "cmdline-tools"), { recursive: true });
    if (fs.existsSync(cmdlineTargetDir)) fs.rmSync(cmdlineTargetDir, { recursive: true, force: true });
    fs.renameSync(cmdInner, cmdlineTargetDir);
    fs.rmSync(tempCmd, { recursive: true, force: true });
    console.log("[Extract] Command-Line Tools extracted successfully!");
  }

  // Verify paths
  const javaExe = path.join(jdkTargetDir, "bin", "java.exe");
  const adbExe = path.join(sdkDir, "platform-tools", "adb.exe");
  const sdkManagerBat = path.join(cmdlineTargetDir, "bin", "sdkmanager.bat");

  console.log("\n=== Toolchain Verification ===");
  const javaVer = execSync(`"${javaExe}" -version 2>&1`).toString().trim();
  console.log(`Java:\n${javaVer}\n`);

  const adbVer = execSync(`"${adbExe}" version`).toString().trim();
  console.log(`ADB:\n${adbVer}\n`);

  // Write environment configuration file
  const envConfig = `# Auto-generated Android & Java Toolchain Paths
JAVA_HOME=${jdkTargetDir}
ANDROID_HOME=${sdkDir}
ANDROID_SDK_ROOT=${sdkDir}
`;
  fs.writeFileSync(path.join(toolsDir, "env.env"), envConfig);
  console.log(`[Success] Toolchain ready in: ${toolsDir}`);
}

main().catch((err) => {
  console.error("Toolchain setup failed:", err);
  process.exit(1);
});
