type Notation = { title: string; plain: string; unicode?: string; latex?: string };
export const notationSets: Record<string, readonly Notation[]> = {
  Mathematics: [
    { title: 'Fractions and ratios', plain: '3/4 = 0.75 = 75%', unicode: '¾ = 0.75 = 75%', latex: '\\frac{3}{4} = 0.75 = 75\\%' },
    { title: 'Algebra', plain: '(x + 2)^2 = x^2 + 4x + 4', unicode: '(x + 2)² = x² + 4x + 4', latex: '(x + 2)^2 = x^2 + 4x + 4' },
    { title: 'Area of a circle', plain: 'A = pi * r^2', unicode: 'A = πr²', latex: 'A = \\pi r^2' },
    { title: 'Derivative', plain: 'd(x^3)/dx = 3x^2', unicode: 'd(x³)/dx = 3x²', latex: '\\frac{d}{dx}x^3 = 3x^2' },
    { title: 'Mean', plain: 'mean = (3 + 5 + 7) / 3 = 5' },
    { title: 'Independent events', plain: 'P(A and B) = P(A) * P(B)', unicode: 'P(A ∩ B) = P(A) · P(B)', latex: 'P(A \\cap B) = P(A)P(B)' },
    { title: 'Identity matrix', plain: 'I = [[1, 0], [0, 1]]', latex: 'I = \\begin{pmatrix}1 & 0 \\\\ 0 & 1\\end{pmatrix}' },
    { title: 'Logical implication', plain: 'p implies q', unicode: 'p ⇒ q', latex: 'p \\Rightarrow q' },
    { title: 'Scientific notation', plain: '0.00042 = 4.2 * 10^(-4)', unicode: '0.00042 = 4.2 × 10⁻⁴', latex: '0.00042 = 4.2 \\times 10^{-4}' },
  ],
  Probability: [
    { title: 'Complement rule', plain: 'P(not A) = 1 - P(A)', unicode: 'P(Aᶜ) = 1 − P(A)', latex: 'P(A^c) = 1 - P(A)' },
    { title: 'Conditional probability', plain: 'P(A given B) = P(A and B) / P(B), where P(B) > 0',
      unicode: 'P(A | B) = P(A ∩ B) / P(B), where P(B) > 0',
      latex: 'P(A \\mid B) = \\frac{P(A \\cap B)}{P(B)},\\quad P(B)>0' },
    { title: 'Fair coin example', plain: 'P(Heads then tails) = (1/2) * (1/2) = 1/4',
      unicode: 'P(Heads then tails) = ½ × ½ = ¼' },
  ],
  Physics: [
    { title: 'Force', plain: '1 N = 1 kg * m / s^2', unicode: '1 N = 1 kg·m·s⁻²' },
    { title: 'Temperature', plain: 'T = 273.15 K at 0 degrees Celsius', unicode: 'T = 273.15 K at 0 °C' },
    { title: 'Electric potential', plain: '1 V = 1 J / C', unicode: '1 V = 1 J·C⁻¹' },
    { title: 'Magnetic flux density', plain: '1 T = 1 Wb / m^2', unicode: '1 T = 1 Wb·m⁻²' },
    { title: 'Waves', plain: 'wave speed = frequency * wavelength', unicode: 'v = fλ', latex: 'v = f\\lambda' },
    { title: 'Optics', plain: 'refractive index = light speed in vacuum / phase speed in the medium' },
  ],
  Chemistry: [
    { title: 'Chemical symbols', plain: 'Na = sodium; Fe = iron; Cu = copper.' },
    { title: 'Molecular formulas', plain: 'H2O, CO2, CH4', unicode: 'H₂O, CO₂, CH₄', latex: 'H_{2}O, CO_{2}, CH_{4}' },
    { title: 'Balanced equation', plain: '2 H2 + O2 -> 2 H2O', unicode: '2 H₂ + O₂ → 2 H₂O' },
    { title: 'Neutralisation balance', plain: 'HCl + NaOH -> NaCl + H2O', unicode: 'HCl + NaOH → NaCl + H₂O' },
    { title: 'Laboratory vocabulary', plain: 'Record the meniscus reading and the uncertainty in the notebook.' },
  ],
  Statistics: [
    { title: 'Median', plain: 'For the ordered sample [2, 5, 9, 12], the median is (5 + 9) / 2 = 7.' },
    { title: 'Sample variance', plain: 's^2 = sum((x_i - mean)^2) / (n - 1)' },
    { title: 'Relative frequency', plain: 'A category with 8 of 40 observations has relative frequency 0.20.' },
  ],
  Engineering: [
    { title: 'Pressure', plain: '1 Pa = 1 N / m^2', unicode: '1 Pa = 1 N·m⁻²' },
    { title: 'Density', plain: 'density = mass / volume; SI unit: kg / m^3', unicode: 'ρ = m / V; SI unit: kg·m⁻³' },
    { title: 'Conductors in series', plain: 'R_total = R1 + R2', unicode: 'Rₜₒₜₐₗ = R₁ + R₂' },
    { title: 'Mechanical power', plain: 'power = work / time; 1 W = 1 J / s', unicode: 'P = W / t; 1 W = 1 J·s⁻¹' },
  ],
  'Professional documentation': [
    { title: 'Measurement record', plain: 'Sample 04 | mass: 12.50 g | volume: 5.00 mL | device: balance B' },
    { title: 'Release record', plain: 'Version 1.4.2\n    Changed: date validation\n    Verified: empty and leap-day inputs' },
    { title: 'Run conditions', plain: 'Record the instrument ID, calibration date, units and conditions before the run.' },
  ],
  'Scientific terminology': [
    { title: 'Precision and accuracy', plain: 'Precision concerns agreement among repeated measurements. Accuracy concerns closeness to a reference value.' },
    { title: 'Control variable', plain: 'Keep the liquid volume constant while comparing the effect of temperature.' },
    { title: 'Uncertainty', plain: 'Report 12.4 mm with an estimated uncertainty of 0.2 mm.', unicode: 'Recorded length: (12.4 ± 0.2) mm.' },
  ],
  Computing: [
    { title: 'JSON', plain: '{"unit":"s","values":[2,3,5]}' },
    { title: 'SQL', plain: 'SELECT unit, value FROM samples ORDER BY value;' },
    { title: 'Regular expression', plain: '^[A-Z]{2}[0-9]{3}$' },
    { title: 'HTML', plain: '<output aria-live="polite">Ready</output>' },
    { title: 'CSS', plain: '.sample { display: grid; gap: 1rem; }' },
    { title: 'JavaScript', plain: 'const squares = [2, 3, 5].map(n => n * n);' },
    { title: 'Python', plain: 'for item in samples:\n    print(item)' },
    { title: 'C', plain: 'int square(int x) { return x * x; }' },
    { title: 'C++', plain: 'std::array<int, 3> values{2, 3, 5};' },
    { title: 'Command line', plain: 'printf "%s\\n" "hello"' },
    { title: 'Prefix sums', plain: 'prefix = [0]\nfor value in readings:\n    prefix.append(prefix[-1] + value)' },
    { title: 'Data structures', plain: 'A queue removes the oldest waiting item first.' },
    { title: 'Binary search', plain: 'Binary search halves the remaining interval in a sorted array.' },
  ],
};

export type Representation = 'plain' | 'unicode' | 'latex';

export const problemTopics = ['Percentage', 'Arithmetic mean', 'Constant speed', 'Ohm’s law', 'Work', 'Wavelength', 'Solution concentration', 'Median', 'Pressure', 'Density', 'Probability', 'Sample variance', 'Molar concentration', 'Binary search', 'Tabular storage', 'Parallel resistance', 'Conditional probability', 'Hexadecimal conversion'] as const;
export type Topic = typeof problemTopics[number];
export type Problem = { question: string; unit: string; expected: number; reasoning: string };

export function makeProblem(topic: Topic, seed: number): Problem {
  // An exercise recurs deterministically. All divisions produce simple decimal results.
  const value = (Math.abs(Math.trunc(seed)) % 17) + 2;
  const factor = (Math.abs(Math.trunc(seed)) % 5) + 2;
  switch (topic) {
    case 'Percentage': return {question: 'A group contains ' + (value * 4) + ' records. How many make up 25%?', unit: 'records', expected: value, reasoning: 'A quarter of the total is the total divided by four.'};
    case 'Arithmetic mean': return {question: 'Find the arithmetic mean of ' + [value - 1, value, value + 1].join(', ') + '.', unit: 'unitless', expected: value, reasoning: 'Sum all three values and divide by three.'};
    case 'Constant speed': return {question: 'A cart travels ' + (value * factor) + ' metres in ' + factor + ' seconds at constant speed. Find its speed.', unit:'m/s', expected:value, reasoning:'Divide distance by elapsed time.'};
    case 'Ohm’s law': return {question: 'An ohmic resistor has resistance ' + value + ' ohms and carries ' + factor + ' amperes. Find the potential difference.', unit:'V', expected:value * factor, reasoning:'Multiply resistance by current to get voltage.'};
    case 'Work': return {question:'A constant force of ' + value + ' newtons acts along a displacement of ' + factor + ' metres. Find the work done.', unit:'J', expected:value * factor, reasoning:'For parallel force and displacement, multiply force by distance.'};
    case 'Wavelength': return {question:'A wave travels at ' + (value * factor) + ' metres per second with a frequency of ' + factor + ' hertz. Find its wavelength.', unit:'m', expected:value, reasoning:'Divide wave speed by frequency.'};
    case 'Solution concentration': return {question:'A solution contains ' + (value * factor) + ' grams of dissolved solute in a final volume of ' + factor + ' litres. Find the mass concentration.', unit:'g/L', expected:value, reasoning:'Divide solute mass by the final solution volume.'};
    case 'Median': {
      const sample = [value - 2, value - 1, value + 1, value + 5];
      return { question: 'Find the median of ' + sample.join(', ') + '.', unit: 'unitless', expected: value,
        reasoning: 'With four ordered values, average the two middle values.' };
    }
    case 'Pressure': return {
      question: 'A force of ' + (value * factor) + ' newtons acts uniformly and perpendicular to ' + factor + ' square metres. Find the pressure.',
      unit: 'Pa', expected: value, reasoning: 'Divide the normal force by the area.',
    };
    case 'Density': return {
      question: 'A sample of mass ' + (value * factor) + ' kilograms occupies ' + factor + ' cubic metres. Find its density.',
      unit: 'kg/m³', expected: value, reasoning: 'Divide the mass by the volume.',
    };
    case 'Probability': return {
      question: 'A box contains ' + factor + ' blue chips and ' + (8 - factor) + ' white chips. One chip is drawn uniformly. Find the probability of drawing blue.',
      unit: 'probability from 0 to 1', expected: factor / 8, reasoning: 'Divide the number of favourable outcomes by eight. Enter the decimal probability.',
    };
    case 'Sample variance': {
      const sample = [value - factor, value, value + factor];
      return {
        question: 'Find the sample variance of ' + sample.join(', ') + '. Use the sample denominator.',
        unit: 'unitless', expected: factor ** 2,
        reasoning: 'The mean is ' + value + '. The squared deviations sum to ' + (2 * factor ** 2) + '. Divide their sum by n − 1 = 2.',
      };
    }
    case 'Molar concentration': return {
      question: 'A solution contains ' + (value * factor) + ' moles of a dissolved substance in ' + (factor * 4) + ' litres of solution. Find the amount concentration.',
      unit: 'mol/L', expected: value / 4, reasoning: 'Divide the amount of solute in moles by the volume of the final solution in litres.',
    };
    case 'Binary search': return {
      question: 'A sorted array holds ' + (2 ** factor - 1) + ' distinct elements. Using midpoint binary search, what is the greatest number of midpoint inspections needed to find an existing element?',
      unit: 'inspections', expected: factor,
      reasoning: 'Each failed midpoint inspection removes one midpoint and halves the remaining range. A complete tree with this many elements has ' + factor + ' levels.',
    };
    case 'Parallel resistance': return {
      question: 'Two equal resistors of ' + (2 * value) + ' ohms are connected in parallel. Find the equivalent resistance.',
      unit: 'Ω', expected: value, reasoning: 'The reciprocal of the equivalent resistance is the sum of the two reciprocal resistances.',
    };
    case 'Conditional probability': return {
      question: 'Among 16 randomly selected records, eight are flagged. Of the flagged records, ' + factor +
        ' have been reviewed. For a uniformly chosen record known to be flagged, find the probability it was reviewed.',
      unit: 'probability from 0 to 1', expected: factor / 8, reasoning: 'Conditioning on the flag restricts the sample to eight records.',
    };
    case 'Hexadecimal conversion': return {
      question: 'Convert hexadecimal ' + factor.toString(16).toUpperCase() + 'A to decimal.',
      unit: 'decimal integer', expected: 16 * factor + 10, reasoning: 'Multiply the left digit by sixteen, then add ten for A.',
    };
    case 'Tabular storage': return {
      question: 'A packed array holds ' + value + ' rows of ' + factor + ' 16-bit integers. There is no padding or metadata. How many bytes store the integers?',
      unit: 'B', expected: value * factor * 2, reasoning: 'Each column uses two bytes per row. Multiply the two-dimensional entry count by two.',
    };
  }
}

export function parseNumericalAnswer(input: string): number | null {
  const text = input.trim().replace(/[०-९]/gu, digit => String(digit.charCodeAt(0) - 0x0966));
  if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/u.test(text)) return null;
  const value = Number(text);
  return Number.isFinite(value) ? value : null;
}
