import { fireEvent, render, screen, within } from "@testing-library/react";
import { invoke } from "@withease/factories";
import { allSettled, fork } from "effector";
import { Provider } from "effector-react";
import { describe, expect, it } from "vitest";

import { createReviewEditor, ReviewEditor } from "@/features/review-editor";

import { userEventSetup } from "../../test-utils";

describe("review form", () => {
  it("announces invalid fields, accepts 300 Unicode characters and keeps an optional title empty", async () => {
    const model = invoke(createReviewEditor);
    const scope = fork();
    await allSettled(model.inputs.createOpened, { scope, params: 121 });
    render(
      <Provider value={scope}>
        <ReviewEditor model={model} />
      </Provider>,
    );
    const user = userEventSetup();
    const publish = screen.getByRole("button", { name: "Опубликовать" });
    const verdict = screen.getByLabelText("Вердикт");
    const text = screen.getByLabelText("Текст отзыва");

    expect(verdict).toHaveFocus();
    expect(publish).toBeDisabled();
    await user.tab();
    expect(verdict).toHaveAttribute("aria-invalid", "true");
    fireEvent.change(text, { target: { value: "🎬".repeat(299) } });
    fireEvent.blur(text);
    expect(text).toHaveAccessibleDescription(/не менее 300/i);

    await user.selectOptions(verdict, "positive");
    fireEvent.change(text, { target: { value: "🎬".repeat(300) } });
    expect(text).toHaveAttribute("aria-invalid", "false");
    expect(publish).toBeEnabled();

    await user.click(text);
    await user.tab();
    expect(screen.getByRole("button", { name: "Отмена" })).toHaveFocus();
    await user.tab();
    expect(publish).toHaveFocus();
  });

  it("limits a replacement paste at the caret even if its ending matches the previous title", async () => {
    const model = invoke(createReviewEditor);
    const scope = fork();
    await allSettled(model.inputs.createOpened, { scope, params: 121 });
    render(
      <Provider value={scope}>
        <ReviewEditor model={model} />
      </Provider>,
    );
    const user = userEventSetup();
    const title = screen.getByLabelText<HTMLInputElement>("Заголовок");
    await user.click(title);
    await user.paste("Старое название🎥");
    title.select();
    await user.paste("🎬".repeat(150) + "🎥");
    expect(title).toHaveValue("🎬".repeat(150));

    title.setSelectionRange(0, 0);
    await user.paste("А");
    expect(title).toHaveValue("🎬".repeat(150));
  });

  it("dismisses the delete confirmation without writing", async () => {
    const model = invoke(createReviewEditor);
    const scope = fork();
    await allSettled(model.inputs.deleteOpened, {
      scope,
      params: {
        movieId: 121,
        review: {
          review_id: 17,
          username: "viewer",
          title: null,
          body: "а".repeat(300),
          verdict: "positive",
          is_edited: false,
          created_at: "2026-01-02T03:04:00Z",
          likes: 0,
          dislikes: 0,
        },
      },
    });
    render(
      <Provider value={scope}>
        <ReviewEditor model={model} />
      </Provider>,
    );

    const dialog = within(screen.getByRole("alertdialog", { name: "Удаление отзыва" }));
    expect(dialog.getByText("Вы уверены, что хотите удалить отзыв? Отзыв нельзя будет восстановить")).toBeVisible();
    await userEventSetup().click(dialog.getByRole("button", { name: "Нет" }));
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(scope.getState(model.outputs.$mode)).toBeNull();
  });
});
