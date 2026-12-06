import fs from "node:fs";
import path from "node:path";

const apiUrl =
  (process.env.EXPO_PUBLIC_API_URL || process.env.API_URL || "").trim() ||
  "https://meb-ses-analiz.alim-cetin37.workers.dev";
const appKey =
  (process.env.EXPO_PUBLIC_APP_API_KEY || process.env.APP_API_KEY || "").trim();

const targetFile = path.resolve(process.cwd(), "src/config.ts");
const content = `// Derleme sırasında otomatik güncellenebilir yapılandırma
export const DEFAULT_API_URL = ${JSON.stringify(apiUrl)};
export const DEFAULT_APP_API_KEY = ${JSON.stringify(appKey)};
`;

fs.writeFileSync(targetFile, content, "utf8");
console.log("Updated src/config.ts with API URL:", apiUrl);
