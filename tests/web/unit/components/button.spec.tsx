import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { Button } from "@/components/ui/button";

describe("Button", () => {
  it("dispara a ação quando recebe um clique", () => {
    const handleClick = vi.fn();

    render(<Button onClick={handleClick}>Continuar</Button>);

    fireEvent.click(screen.getByRole("button", { name: "Continuar" }));

    expect(handleClick).toHaveBeenCalledTimes(1);
  });
});
