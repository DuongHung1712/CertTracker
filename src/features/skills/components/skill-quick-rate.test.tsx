// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SkillQuickRate } from "./skill-quick-rate";

describe("SkillQuickRate component", () => {
  afterEach(cleanup);

  it("renders 0 to 5 rating pills with aria labels and checked status", () => {
    const handleRate = vi.fn();
    render(
      <SkillQuickRate
        skillName="FastAPI & AsyncIO"
        currentLevel={3}
        onRate={handleRate}
      />,
    );

    const radiogroup = screen.getByRole("radiogroup", {
      name: "Your level for FastAPI & AsyncIO",
    });
    expect(radiogroup).toBeDefined();

    const radios = screen.getAllByRole("radio");
    expect(radios).toHaveLength(6);

    // Pill 3 should be checked
    expect(radios[3].getAttribute("aria-checked")).toBe("true");
    expect(radios[0].getAttribute("aria-checked")).toBe("false");
    expect(radios[4].getAttribute("aria-checked")).toBe("false");

    // H10: Native title matches "{n} · {LEVEL_SCALE_GUIDE[n].title}"
    expect(radios[0].getAttribute("title")).toBe("0 · None");
    expect(radios[1].getAttribute("title")).toBe("1 · Novice");
    expect(radios[5].getAttribute("title")).toBe("5 · SME / Expert");
  });

  it("triggers onRate callback when a pill is clicked", async () => {
    const user = userEvent.setup();
    const handleRate = vi.fn();

    render(
      <SkillQuickRate
        skillName="FastAPI & AsyncIO"
        currentLevel={2}
        onRate={handleRate}
      />,
    );

    const level4Pill = screen.getByRole("radio", { name: /Level 4/i });
    await user.click(level4Pill);

    expect(handleRate).toHaveBeenCalledWith(4);
  });

  it("triggers onRate on digit key press (0–5) when radiogroup is focused", async () => {
    const user = userEvent.setup();
    const handleRate = vi.fn();

    render(
      <SkillQuickRate
        skillName="FastAPI & AsyncIO"
        currentLevel={2}
        onRate={handleRate}
      />,
    );

    screen.getByRole("radio", { checked: true }).focus();

    await user.keyboard("5");
    expect(handleRate).toHaveBeenCalledWith(5);

    await user.keyboard("0");
    expect(handleRate).toHaveBeenCalledWith(0);
  });

  it("supports arrow key navigation (ArrowRight and ArrowLeft)", async () => {
    const user = userEvent.setup();
    const handleRate = vi.fn();

    render(
      <SkillQuickRate
        skillName="FastAPI & AsyncIO"
        currentLevel={2}
        onRate={handleRate}
      />,
    );

    screen.getByRole("radio", { checked: true }).focus();

    await user.keyboard("{ArrowRight}");
    expect(handleRate).toHaveBeenCalledWith(3);

    await user.keyboard("{ArrowLeft}");
    expect(handleRate).toHaveBeenCalledWith(1);
  });

  it("renders neutral unchecked state with tabIndex 0 on level 0 when currentLevel is null", () => {
    render(
      <SkillQuickRate
        skillName="FastAPI & AsyncIO"
        currentLevel={null}
        onRate={vi.fn()}
      />,
    );

    const radios = screen.getAllByRole("radio");
    expect(radios).toHaveLength(6);
    for (const radio of radios) {
      expect(radio.getAttribute("aria-checked")).toBe("false");
    }
    expect(radios[0].getAttribute("tabindex")).toBe("0");
    expect(radios[1].getAttribute("tabindex")).toBe("-1");
  });

  it("does not hijack ArrowUp or ArrowDown and supports Home/End and Level 5 review aria-label", async () => {
    const user = userEvent.setup();
    const handleRate = vi.fn();

    render(
      <SkillQuickRate
        skillName="FastAPI & AsyncIO"
        currentLevel={2}
        onRate={handleRate}
      />,
    );

    const level5 = screen.getByRole("radio", { name: /Level 5.*\(requires manager review\)/i });
    expect(level5).toBeDefined();

    screen.getByRole("radio", { checked: true }).focus();
    await user.keyboard("{ArrowUp}{ArrowDown}");
    expect(handleRate).not.toHaveBeenCalled();

    await user.keyboard("{Home}");
    expect(handleRate).toHaveBeenLastCalledWith(0);

    await user.keyboard("{End}");
    expect(handleRate).toHaveBeenLastCalledWith(5);
  });

});
