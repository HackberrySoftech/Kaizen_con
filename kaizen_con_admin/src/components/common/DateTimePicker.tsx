import React, { useEffect, useRef } from "react";
import flatpickr from "flatpickr";
import type { Instance as FlatpickrInstance } from "flatpickr/dist/types/instance";

interface DateTimePickerProps {
  /** "YYYY-MM-DDTHH:MM", or "" when empty */
  value: string;
  onChange: (dateTimeStr: string) => void;
  placeholder?: string;
  disabled?: boolean;
  className?: string;
  /** Earliest selectable moment, same format as value. Read once on mount. */
  minDate?: string;
}

export const DateTimePicker: React.FC<DateTimePickerProps> = ({
  value,
  onChange,
  placeholder = "Select date & time",
  disabled = false,
  className = "",
  minDate,
}) => {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const fpRef = useRef<FlatpickrInstance | null>(null);
  const onChangeRef = useRef(onChange);

  useEffect(() => {
    onChangeRef.current = onChange;
  }, [onChange]);

  useEffect(() => {
    if (!inputRef.current) return;

    fpRef.current = flatpickr(inputRef.current, {
      enableTime: true,
      time_24hr: false,
      dateFormat: "Y-m-d\\TH:i",
      altInput: true,
      altFormat: "d-M-Y h:i K",
      altInputClass:
        "w-full pl-4 pr-10 py-2.5 text-xs sm:text-sm border border-gray-200 dark:border-gray-700 rounded-xl bg-white dark:bg-gray-800 text-gray-900 dark:text-gray-100 focus:outline-none focus:border-[#AA2D7B] focus:ring-2 focus:ring-[#AA2D7B]/20 transition-all shadow-2xs cursor-pointer",
      disableMobile: true,
      defaultDate: value || undefined,
      minDate: minDate || undefined,
      onChange: (_selectedDates, dateStr) => {
        onChangeRef.current(dateStr);
      },
    });

    return () => {
      fpRef.current?.destroy();
      fpRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Sync external value changes into flatpickr
  useEffect(() => {
    const fp = fpRef.current;
    if (!fp || fp.input.value === value) return;
    if (value) {
      fp.setDate(value, false);
    } else {
      fp.clear(false);
    }
  }, [value]);

  return (
    <div className={`relative flex items-center w-full ${className}`}>
      <input
        ref={inputRef}
        type="text"
        disabled={disabled}
        placeholder={placeholder}
        defaultValue={value}
        className="hidden"
      />
      <button
        type="button"
        onClick={() => fpRef.current?.open()}
        disabled={disabled}
        className="absolute right-3 text-gray-400 dark:text-gray-500 hover:text-[#AA2D7B] dark:hover:text-[#AA2D7B] flex items-center transition-colors cursor-pointer"
        aria-label="Open date and time picker"
        tabIndex={-1}
      >
        <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2">
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z"
          />
        </svg>
      </button>
    </div>
  );
};
