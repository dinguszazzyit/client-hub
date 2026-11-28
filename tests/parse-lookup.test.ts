import { readFileSync } from "fs";
import path from "path";
import { describe, expect, it } from "vitest";
import { channelPlatform, parseLookupCsv, parsePreferredChannels, splitRosterAddresses } from "../src/lib/seed/parse-lookup";
import { plainTextToHtml } from "../src/lib/text";

describe("am lookup csv", () => {
  const csv = readFileSync(path.join(process.cwd(), "data", "am_lookup.csv"), "utf8");
  const rows = parseLookupCsv(csv);

  it("parses every client, including quoted names", () => {
    expect(rows).toHaveLength(84);
    expect(rows.find((row) => row.name === "Bloomkin, LLC.")?.domains).toEqual([]);
    expect(rows.find((row) => row.name === "BIC Corporation")?.domains).toEqual(["bicworld.com"]);
    expect(rows.find((row) => row.name === "City Towings")?.domains).toEqual([]);
    expect(rows.find((row) => row.name === "Spokane Exercise Equipment")?.domains).toEqual(["spokaneexercise.com"]);
    expect(rows.find((row) => row.name === "Hosting Clients (PE Dental, etc.)")?.domains).toEqual([]);
    const vitamins = rows.find((row) => row.name === "21st Century Vitamins");
    expect(vitamins?.domains).toContain("21stcenturyvitamins.com");
    expect(vitamins?.ams[0]?.email).toBe("bpaixao@dingusandzazzy.com");
    expect(vitamins?.squad).toBe("Betina & Sofia");
    expect(vitamins?.missiveLabelName).toBe("21st Century Vitamins");
    const paused = rows.find((row) => row.name === "Rite Route");
    expect(paused?.status).toBe("paused");
    expect(paused?.ams).toEqual([]);
  });
});

describe("public email domains", () => {
  it("keeps a company domain and stores a free-inbox address as a contact", () => {
    const split = splitRosterAddresses("acme.com; gmail.com; pat@gmail.com; owner@acme.com");
    expect(split.domains).toEqual(["acme.com"]);
    expect(split.contacts).toEqual(["pat@gmail.com", "owner@acme.com"]);
  });
});
describe("preferred channels", () => {
  it("splits planned channels and ignores placeholders", () => {
    expect(parsePreferredChannels("Email; (planned: airtable)")).toEqual(["Email", "airtable"]);
    expect(parsePreferredChannels("-")).toEqual([]);
    expect(parsePreferredChannels("TBD")).toEqual([]);
    expect(channelPlatform("Monday.com")).toBe("monday");
    expect(channelPlatform("Teams")).toBe("teams");
  });
});

describe("draft html", () => {
  it("escapes html so a draft body cannot inject markup", () => {
    const html = plainTextToHtml("Hello <script>alert(1)</script>\n\nNext line");
    expect(html).not.toContain("<script>");
    expect(html).toContain("&lt;script&gt;");
    expect(html.startsWith("<div>")).toBe(true);
  });
});
