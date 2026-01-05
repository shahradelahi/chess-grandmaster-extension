import { Tooltip } from './Tooltip';

interface SliderProps {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  tooltip?: string;
  onChange: (val: number) => void;
}

export function Slider({ label, value, min, max, step, tooltip, onChange }: SliderProps) {
  return (
    <div class='control-group'>
      <div class='label-row'>
        <label>
          {label}
          {tooltip && <Tooltip content={tooltip}>i</Tooltip>}
        </label>
        <span class='val-display'>{value}</span>
      </div>
      <input
        type='range'
        min={min}
        max={max}
        step={step}
        value={value}
        onInput={(e) => onChange(parseFloat((e.target as HTMLInputElement).value))}
      />
    </div>
  );
}
