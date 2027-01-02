import { test } from "@playwright/test";
import { typedNumberCases } from "./live-typed-number-cases";

// The language of the browser itself (not of the page): it decides how the browser's own number box reads a comma.
test.use({ launchOptions: { ...(process.env.PW_CHROMIUM ? { executablePath: process.env.PW_CHROMIUM } : {}), args: ["--lang=sv-SE"], env: { ...process.env, LANGUAGE: "sv_SE", LANG: "sv_SE.UTF-8" } } });

typedNumberCases("swedish");
