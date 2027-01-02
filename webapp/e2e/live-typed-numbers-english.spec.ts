import { test } from "@playwright/test";
import { typedNumberCases } from "./live-typed-number-cases";

// The language of the browser itself (not of the page): it decides how the browser's own number box reads a comma.
test.use({ launchOptions: { ...(process.env.PW_CHROMIUM ? { executablePath: process.env.PW_CHROMIUM } : {}), args: ["--lang=en-US"], env: { ...process.env, LANGUAGE: "en_US", LANG: "en_US.UTF-8" } } });

typedNumberCases("english");
