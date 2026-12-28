import React, { FC } from "react";
import { Radio } from "ui-react";
import { useTranslation } from "../../../contexts";
import { i18nKeys } from "../../../contexts/app-context/states";
import { DisclaimerSource } from "../../../utils/disclaimerSource";
import "./DisclaimerSourceOptions.scss";

interface DisclaimerSourceOptionsProps {
  value: DisclaimerSource;
  onChange: (value: DisclaimerSource) => void;
}

export const DisclaimerSourceOptions: FC<DisclaimerSourceOptionsProps> = ({ value, onChange }) => {
  const { getText } = useTranslation();
  const options = [
    {
      value: DisclaimerSource.ATLAS,
      title: getText(i18nKeys.DISCLAIMER__SOURCE_ATLAS),
      description: getText(i18nKeys.DISCLAIMER__SOURCE_ATLAS_DESCRIPTION),
    },
    {
      value: DisclaimerSource.CUSTOM,
      title: getText(i18nKeys.DISCLAIMER__SOURCE_CUSTOM),
      description: getText(i18nKeys.DISCLAIMER__SOURCE_CUSTOM_DESCRIPTION),
    },
  ];

  return (
    <div className="disclaimer-source" role="radiogroup" aria-label={getText(i18nKeys.DISCLAIMER__TITLE)}>
      {options.map((option) => (
        <label
          key={option.value}
          className={`disclaimer-source__option${value === option.value ? " disclaimer-source__option--selected" : ""}`}
        >
          <Radio
            name="disclaimer-source"
            value={option.value}
            checked={value === option.value}
            onChange={() => onChange(option.value)}
          />
          <span className="disclaimer-source__text">
            <span className="disclaimer-source__title">{option.title}</span>
            <span className="disclaimer-source__description">{option.description}</span>
          </span>
        </label>
      ))}
    </div>
  );
};
