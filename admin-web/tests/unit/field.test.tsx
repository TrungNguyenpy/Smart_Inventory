import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";

describe("Field", () => {
  it("nối nhãn, gợi ý và lỗi với ô nhập", () => {
    render(
      <Field label="Số lượng" hint="Đơn vị gốc" error="phải lớn hơn 0">
        {(control) => <Input {...control} />}
      </Field>,
    );
    const input = screen.getByLabelText("Số lượng");
    const described = (input.getAttribute("aria-describedby") ?? "")
      .split(" ")
      .map((id) => document.getElementById(id)?.textContent);
    expect(input.getAttribute("aria-invalid")).toBe("true");
    expect(described).toEqual(["Đơn vị gốc", "phải lớn hơn 0"]);
  });

  it("không đánh dấu lỗi khi hợp lệ", () => {
    render(<Field label="Tên">{(control) => <Input {...control} />}</Field>);
    const input = screen.getByLabelText("Tên");
    expect(input.hasAttribute("aria-invalid")).toBe(false);
    expect(input.hasAttribute("aria-describedby")).toBe(false);
  });
});
