import { expect, test } from "@playwright/test";

const site = "http://127.0.0.1:3034";
const endpoint = "https://eu.i.posthog.com/i/v0/e/";

test("setup analytics require consent and send only defined setup data", async ({ context, page }) => {
  test.skip(!process.env.NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN, "Build with a public PostHog token to exercise opt-in.");
  const events: Array<{ event: string; distinct_id: string; properties: Record<string, unknown> }> = [];
  await page.route(endpoint, async (route) => {
    events.push(route.request().postDataJSON());
    await route.fulfill({ json: { status: 1 }, headers: { "access-control-allow-origin": site } });
  });

  await page.goto(site + "/install/?private=never-send", { referer: "https://www.reddit.com/r/sample/private" });
  const controls = page.getByRole("region", { name: "Help improve setup" });
  await expect(controls.getByRole("button", { name: "Allow analytics" })).toBeVisible();
  await controls.getByRole("button", { name: "Decline analytics" }).click();
  await page.getByRole("button", { name: "I tried this — mark complete" }).click();
  expect(events).toHaveLength(0);
  expect((await context.cookies()).some(({ name }) => name === "ninai_setup_analytics_id")).toBe(false);

  await controls.getByRole("button", { name: "Allow analytics" }).click();
  await expect.poll(() => events.map(({ event }) => event)).toEqual(["setup_guide_viewed"]);
  const view = events[0];
  expect(view.distinct_id).toMatch(/^[0-9a-f-]{36}$/);
  expect(view.properties).toEqual({ source: "reddit", "$process_person_profile": false, "$geoip_disable": true });

  await controls.getByLabel("Where did you get stuck?").selectOption("connect");
  await controls.getByRole("button", { name: "Send setup result" }).click();
  await expect(controls.getByRole("status")).toHaveText("Thanks for reporting your setup result.");
  expect(events[1].distinct_id).toBe(view.distinct_id);
  expect(events[1].properties.stage).toBe("connect");

  await page.reload();
  await expect.poll(() => events.map(({ event }) => event)).toEqual([
    "setup_guide_viewed", "setup_outcome_reported", "setup_guide_viewed",
  ]);
  expect(events[2].distinct_id).toBe(view.distinct_id);
  await controls.getByRole("button", { name: "Turn off analytics" }).click();
  await page.reload();
  await expect(controls.getByRole("status")).toHaveText("Analytics are off.");
  expect((await context.cookies()).some(({ name }) => name === "ninai_setup_analytics_id")).toBe(false);
  expect(events).toHaveLength(3);
});
