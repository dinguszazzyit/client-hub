import { loadEnvFile } from "../src/lib/load-env";

loadEnvFile();
process.env.ALLOWED_EMAIL_DOMAIN ||= "dingusandzazzy.com";
process.env.INGEST_API_KEY ||= "test-ingest-key";
process.env.DATABASE_URL ||= "postgresql://clienthub:clienthub@localhost:5432/clienthub?schema=public";
