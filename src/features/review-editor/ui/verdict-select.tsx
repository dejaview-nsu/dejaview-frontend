import { ChevronDown, ThumbsDown, ThumbsUp } from "lucide-react";
import { type Ref } from "react";
import { Button, Label, ListBox, ListBoxItem, Popover, Select, SelectValue } from "react-aria-components";

import { cn } from "@/shared/lib";

import { type Verdict, VERDICTS } from "../lib/draft";

const verdictStyles = {
  positive: "bg-success-bg text-success-text",
  neutral: "text-ink",
  negative: "bg-error-bg text-error-text",
};

const VerdictLabel = ({ value, label }: { value: Verdict; label: string }) => (
  <span className={cn("inline-flex items-center gap-1.5 rounded-lg px-2 py-0.5", verdictStyles[value])}>
    {value === "positive" && <ThumbsUp size={22} strokeWidth={1.5} aria-hidden="true" />}
    {value === "negative" && <ThumbsDown size={22} strokeWidth={1.5} aria-hidden="true" />}
    {label}
  </span>
);

export const VerdictSelect = ({
  id,
  value,
  invalid,
  disabled,
  buttonRef,
  onChange,
  onBlur,
}: {
  id: string;
  value: Verdict | "";
  invalid: boolean;
  disabled: boolean;
  buttonRef: Ref<HTMLButtonElement>;
  onChange: (value: Verdict) => void;
  onBlur: () => void;
}) => (
  <Select
    selectedKey={value || null}
    placeholder="Выберите вердикт"
    isRequired
    isDisabled={disabled}
    isInvalid={invalid}
    validationBehavior="aria"
    onSelectionChange={(key) => {
      const option = VERDICTS.find((option) => option.value === key);

      if (option) onChange(option.value);
    }}
    onBlur={onBlur}
    className="flex min-w-0 flex-col gap-2"
  >
    <Label>
      Вердикт <span aria-hidden="true">*</span>
    </Label>
    <Button
      ref={buttonRef}
      id={id}
      aria-invalid={invalid}
      aria-describedby={invalid ? id + "-error" : undefined}
      className={cn(
        "flex h-12 w-full cursor-pointer items-center justify-between gap-4 border border-border-default bg-input px-4 text-left text-base text-ink outline-link focus-visible:outline-2 focus-visible:outline-offset-2 disabled:cursor-default",
        invalid && "border-error-text",
      )}
    >
      <SelectValue>
        {() => {
          const option = VERDICTS.find((option) => option.value === value);

          return option ? <VerdictLabel {...option} /> : <span className="text-muted">Выберите вердикт</span>;
        }}
      </SelectValue>
      <ChevronDown size={20} strokeWidth={1.5} aria-hidden="true" className="shrink-0 text-muted" />
    </Button>
    <Popover
      placement="bottom start"
      offset={0}
      className="z-50 w-(--trigger-width) border border-border-default bg-card font-body text-base text-ink shadow-hard"
    >
      <ListBox className="outline-none">
        {VERDICTS.map((option) => (
          <ListBoxItem
            key={option.value}
            id={option.value}
            textValue={option.label}
            className="flex min-h-12 cursor-pointer items-center border-b border-dashed border-divider px-4 py-2 outline-none last:border-b-0 data-[focused]:bg-hover data-[focus-visible]:outline-2 data-[focus-visible]:-outline-offset-2 data-[focus-visible]:outline-link"
          >
            <VerdictLabel {...option} />
          </ListBoxItem>
        ))}
      </ListBox>
    </Popover>
  </Select>
);
