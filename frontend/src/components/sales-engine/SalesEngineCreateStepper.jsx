const steps = [
  {
    id: 1,
    title: "Select Products",
    description: "Choose category and products",
  },
  {
    id: 2,
    title: "Select Members",
    description: "Choose members for the campaign",
  },
  {
    id: 3,
    title: "Review & Finalize",
    description: "Confirm and create campaign",
  },
];

function SalesEngineCreateStepper({ currentStep, maxAccessibleStep = 1, onStepChange }) {
  const activeStep = steps.find((step) => step.id === currentStep) || steps[0];

  return (
    <div className="sales-engine-create-stepper-wrap">
      <div className="sales-engine-create-stepper" aria-label="Campaign creation steps">
        {steps.map((step, index) => {
          const active = step.id === currentStep;
          const complete = step.id < currentStep;
          const accessible = step.id <= maxAccessibleStep;
          const dotClassName = [
            "sales-engine-step-dot",
            active ? "is-active" : "",
            complete ? "is-complete" : "",
          ].filter(Boolean).join(" ");

          return (
            <button
              type="button"
              key={step.id}
              className="sales-engine-create-stepper-item"
              onClick={() => onStepChange?.(step.id)}
              disabled={!accessible}
              aria-current={active ? "step" : undefined}
            >
              <span className={dotClassName}>
                {step.id}
              </span>
              <span className="sales-engine-step-copy">
                <strong>{step.title}</strong>
                <small>{step.description}</small>
              </span>
              {index < steps.length - 1 ? <span className="sales-engine-step-line" aria-hidden="true" /> : null}
            </button>
          );
        })}
      </div>

      <div className="sales-engine-stepper-caption" aria-hidden="true">
        <strong>{activeStep.title}</strong>
        <small>{activeStep.description}</small>
      </div>
    </div>
  );
}

export default SalesEngineCreateStepper;
