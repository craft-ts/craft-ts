// PROTOTYPE INPUT — ordinary templates; no hand-written DOM plan or slot table.
import {
  craftComponent,
  div,
  span,
  button,
  type Input,
} from '@craft-ts/component';
export function createCreationFixtures(onClick: () => void) {
  const Value = craftComponent(
    'GeneratedContractValue',
    (inputs: {
      value: Input<{ label: string | false | null; enabled: boolean }>;
    }) =>
      div(
        {
          'data-compiled': 'value',
          'aria-checked': function* () {
            return (yield* inputs.value()).enabled;
          },
          'data-flag': function* () {
            return (yield* inputs.value()).enabled;
          },
        },
        [
          span({ 'data-compiled': 'text' }, function* () {
            return (yield* inputs.value()).label;
          }),
        ],
      ),
  );
  const Pair = craftComponent(
    'GeneratedContractPair',
    (inputs: { a: Input<{ text: string }>; b: Input<{ text: string }> }) =>
      div({ 'data-compiled': 'pair' }, [
        span({ 'data-compiled': 'a' }, function* () {
          return (yield* inputs.a()).text;
        }),
        span({ 'data-compiled': 'b' }, function* () {
          return (yield* inputs.b()).text;
        }),
      ]),
  );
  const Event = craftComponent('GeneratedContractEvent', () =>
    button({ onClick: () => onClick(), 'data-compiled': 'event' }, 'event'),
  );
  return { Value, Pair, Event };
}

export function createCreationFields(read: (index: number) => string) {
  const Fields = craftComponent('FanoutFieldsPrototype', () =>
    div({ id: 'fanout' }, [
      span({ 'data-field': 0 }, () => read(0)),
      span({ 'data-field': 1 }, () => read(1)),
      span({ 'data-field': 2 }, () => read(2)),
      span({ 'data-field': 3 }, () => read(3)),
      span({ 'data-field': 4 }, () => read(4)),
      span({ 'data-field': 5 }, () => read(5)),
      span({ 'data-field': 6 }, () => read(6)),
      span({ 'data-field': 7 }, () => read(7)),
      span({ 'data-field': 8 }, () => read(8)),
      span({ 'data-field': 9 }, () => read(9)),
      span({ 'data-field': 10 }, () => read(10)),
      span({ 'data-field': 11 }, () => read(11)),
      span({ 'data-field': 12 }, () => read(12)),
      span({ 'data-field': 13 }, () => read(13)),
      span({ 'data-field': 14 }, () => read(14)),
      span({ 'data-field': 15 }, () => read(15)),
      span({ 'data-field': 16 }, () => read(16)),
      span({ 'data-field': 17 }, () => read(17)),
      span({ 'data-field': 18 }, () => read(18)),
      span({ 'data-field': 19 }, () => read(19)),
      span({ 'data-field': 20 }, () => read(20)),
      span({ 'data-field': 21 }, () => read(21)),
      span({ 'data-field': 22 }, () => read(22)),
      span({ 'data-field': 23 }, () => read(23)),
      span({ 'data-field': 24 }, () => read(24)),
      span({ 'data-field': 25 }, () => read(25)),
      span({ 'data-field': 26 }, () => read(26)),
      span({ 'data-field': 27 }, () => read(27)),
      span({ 'data-field': 28 }, () => read(28)),
      span({ 'data-field': 29 }, () => read(29)),
      span({ 'data-field': 30 }, () => read(30)),
      span({ 'data-field': 31 }, () => read(31)),
      span({ 'data-field': 32 }, () => read(32)),
      span({ 'data-field': 33 }, () => read(33)),
      span({ 'data-field': 34 }, () => read(34)),
      span({ 'data-field': 35 }, () => read(35)),
      span({ 'data-field': 36 }, () => read(36)),
      span({ 'data-field': 37 }, () => read(37)),
      span({ 'data-field': 38 }, () => read(38)),
      span({ 'data-field': 39 }, () => read(39)),
      span({ 'data-field': 40 }, () => read(40)),
      span({ 'data-field': 41 }, () => read(41)),
      span({ 'data-field': 42 }, () => read(42)),
      span({ 'data-field': 43 }, () => read(43)),
      span({ 'data-field': 44 }, () => read(44)),
      span({ 'data-field': 45 }, () => read(45)),
      span({ 'data-field': 46 }, () => read(46)),
      span({ 'data-field': 47 }, () => read(47)),
      span({ 'data-field': 48 }, () => read(48)),
      span({ 'data-field': 49 }, () => read(49)),
      span({ 'data-field': 50 }, () => read(50)),
      span({ 'data-field': 51 }, () => read(51)),
      span({ 'data-field': 52 }, () => read(52)),
      span({ 'data-field': 53 }, () => read(53)),
      span({ 'data-field': 54 }, () => read(54)),
      span({ 'data-field': 55 }, () => read(55)),
      span({ 'data-field': 56 }, () => read(56)),
      span({ 'data-field': 57 }, () => read(57)),
      span({ 'data-field': 58 }, () => read(58)),
      span({ 'data-field': 59 }, () => read(59)),
      span({ 'data-field': 60 }, () => read(60)),
      span({ 'data-field': 61 }, () => read(61)),
      span({ 'data-field': 62 }, () => read(62)),
      span({ 'data-field': 63 }, () => read(63)),
      span({ 'data-field': 64 }, () => read(64)),
      span({ 'data-field': 65 }, () => read(65)),
      span({ 'data-field': 66 }, () => read(66)),
      span({ 'data-field': 67 }, () => read(67)),
      span({ 'data-field': 68 }, () => read(68)),
      span({ 'data-field': 69 }, () => read(69)),
      span({ 'data-field': 70 }, () => read(70)),
      span({ 'data-field': 71 }, () => read(71)),
      span({ 'data-field': 72 }, () => read(72)),
      span({ 'data-field': 73 }, () => read(73)),
      span({ 'data-field': 74 }, () => read(74)),
      span({ 'data-field': 75 }, () => read(75)),
      span({ 'data-field': 76 }, () => read(76)),
      span({ 'data-field': 77 }, () => read(77)),
      span({ 'data-field': 78 }, () => read(78)),
      span({ 'data-field': 79 }, () => read(79)),
      span({ 'data-field': 80 }, () => read(80)),
      span({ 'data-field': 81 }, () => read(81)),
      span({ 'data-field': 82 }, () => read(82)),
      span({ 'data-field': 83 }, () => read(83)),
      span({ 'data-field': 84 }, () => read(84)),
      span({ 'data-field': 85 }, () => read(85)),
      span({ 'data-field': 86 }, () => read(86)),
      span({ 'data-field': 87 }, () => read(87)),
      span({ 'data-field': 88 }, () => read(88)),
      span({ 'data-field': 89 }, () => read(89)),
      span({ 'data-field': 90 }, () => read(90)),
      span({ 'data-field': 91 }, () => read(91)),
      span({ 'data-field': 92 }, () => read(92)),
      span({ 'data-field': 93 }, () => read(93)),
      span({ 'data-field': 94 }, () => read(94)),
      span({ 'data-field': 95 }, () => read(95)),
      span({ 'data-field': 96 }, () => read(96)),
      span({ 'data-field': 97 }, () => read(97)),
      span({ 'data-field': 98 }, () => read(98)),
      span({ 'data-field': 99 }, () => read(99)),
      span({ 'data-field': 100 }, () => read(100)),
      span({ 'data-field': 101 }, () => read(101)),
      span({ 'data-field': 102 }, () => read(102)),
      span({ 'data-field': 103 }, () => read(103)),
      span({ 'data-field': 104 }, () => read(104)),
      span({ 'data-field': 105 }, () => read(105)),
      span({ 'data-field': 106 }, () => read(106)),
      span({ 'data-field': 107 }, () => read(107)),
      span({ 'data-field': 108 }, () => read(108)),
      span({ 'data-field': 109 }, () => read(109)),
      span({ 'data-field': 110 }, () => read(110)),
      span({ 'data-field': 111 }, () => read(111)),
      span({ 'data-field': 112 }, () => read(112)),
      span({ 'data-field': 113 }, () => read(113)),
      span({ 'data-field': 114 }, () => read(114)),
      span({ 'data-field': 115 }, () => read(115)),
      span({ 'data-field': 116 }, () => read(116)),
      span({ 'data-field': 117 }, () => read(117)),
      span({ 'data-field': 118 }, () => read(118)),
      span({ 'data-field': 119 }, () => read(119)),
      span({ 'data-field': 120 }, () => read(120)),
      span({ 'data-field': 121 }, () => read(121)),
      span({ 'data-field': 122 }, () => read(122)),
      span({ 'data-field': 123 }, () => read(123)),
      span({ 'data-field': 124 }, () => read(124)),
      span({ 'data-field': 125 }, () => read(125)),
      span({ 'data-field': 126 }, () => read(126)),
      span({ 'data-field': 127 }, () => read(127)),
    ]),
  );
  return Fields;
}
