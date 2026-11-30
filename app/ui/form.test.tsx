// The password field with a Show / Hide button, and the plain Field it shares markup with.
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Field, PasswordField } from "./form";

function attr(html: string, tag: string, name: string) {
  const element = html.match(new RegExp(`<${tag}\\b[^>]*>`))?.[0] ?? "";
  return element.match(new RegExp(`\\s${name}="([^"]*)"`, "i"))?.[1];
}

describe("PasswordField", () => {
  const html = renderToStaticMarkup(
    <form>
      <PasswordField label="Password" name="password" autoComplete="current-password" required />
    </form>,
  );

  it("starts hidden and keeps the input's own attributes", () => {
    expect(attr(html, "input", "type")).toBe("password");
    expect(attr(html, "input", "name")).toBe("password");
    expect(attr(html, "input", "autocomplete")).toBe("current-password");
    expect(attr(html, "input", "spellcheck")).toBe("false");
    expect(attr(html, "input", "autocapitalize")).toBe("none");
    expect(attr(html, "input", "autocorrect")).toBe("off");
  });

  it("has one button that never submits and points at the input", () => {
    expect(html.match(/<button\b/g)).toHaveLength(1);
    expect(html).toContain('<button type="button"');
    expect(attr(html, "button", "aria-pressed")).toBe("false");
    expect(attr(html, "button", "aria-label")).toBe("Show password");
    expect(attr(html, "button", "aria-controls")).toBe(attr(html, "input", "id"));
    expect(html).toContain(">Show</button>");
  });

  it("gives two fields in one form distinct ids", () => {
    const two = renderToStaticMarkup(
      <form>
        <PasswordField label="Password" name="password" />
        <PasswordField label="Repeat" name="repeat" />
      </form>,
    );
    const controls = [...two.matchAll(/aria-controls="([^"]*)"/g)].map((match) => match[1]);
    expect(controls).toHaveLength(2);
    expect(controls[0]).not.toBe(controls[1]);
  });
});

describe("Field", () => {
  it("is unchanged: no button, no input row", () => {
    const html = renderToStaticMarkup(<Field label="Email" name="email" type="email" />);
    expect(html).not.toContain("<button");
    expect(html).not.toContain("inputRow");
  });
});
