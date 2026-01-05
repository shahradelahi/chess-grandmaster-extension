import { Tooltip } from './Tooltip';

interface ToggleProps {
  label: string;
  checked: boolean;
  tooltip?: string;
  onChange: (val: boolean) => void;
}

export function Toggle({ label, checked, tooltip, onChange }: ToggleProps) {
  return (
    <div class='toggle-row'>
      <span class='section-header' style='margin: 0'>
        {label}
        {tooltip && <Tooltip content={tooltip}>i</Tooltip>}
      </span>
      <label class='switch'>
        <input
          type='checkbox'
          checked={checked}
          onChange={(e) => onChange((e.target as HTMLInputElement).checked)}
        />
        <span class='slider round'></span>
      </label>
    </div>
  );
}
