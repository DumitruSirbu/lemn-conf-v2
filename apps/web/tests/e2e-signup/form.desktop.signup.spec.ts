import {
  askAvailability,
  availabilitySentence,
} from "./support/availability-answers";
import { expect, test } from "./support/fixtures";
import {
  companyNameField,
  openForm,
  submitButton,
  subdomainField,
} from "./support/form-page";
import { slugOfTheRun } from "./support/run-environment";
import { plantSignUp } from "./support/sign-up-rows";

// W5-S6, the sign-up form on a desktop viewport (1440 x 900, no touch): it loads, fits, tells an address free or taken,
// and sends nothing by itself. No submit here: the budget of the run is spent on the phone.

test("the form loads, fits the window and tells an address free or taken", async ({
  page,
  watched,
}) => {
  const held = await plantSignUp({ slug: slugOfTheRun("dheld") });
  await openForm(page);

  await expect(companyNameField(page)).toBeVisible();
  await expect(submitButton(page)).toBeVisible();
  const overflows = await page.evaluate(
    () => document.documentElement.scrollWidth > window.innerWidth,
  );
  expect(overflows).toBe(false);

  await subdomainField(page).fill(slugOfTheRun("dfree"));
  await subdomainField(page).blur();
  await expect(page.getByText(availabilitySentence.available)).toBeVisible();
  await subdomainField(page).fill(held.slug);
  await subdomainField(page).blur();
  await expect(page.getByText(availabilitySentence.taken)).toBeVisible();
  expect((await askAvailability(page, held.slug)).body).toEqual({
    status: "taken",
  });
  expect(watched.posts.filter((path) => path.endsWith("/submit"))).toEqual([]);
});
