import { describe, expect, it } from 'vitest'
import InputParser from '../InputParser'
import RangeConstraintTokenDefinition from '../RangeConstraintTokenDefinition'
import RangeConstraintPatternDefinition from '../RangeConstraintPatternDefinition'

const parse = (input: string) => {
  const parser = new InputParser(
    RangeConstraintTokenDefinition.tokenDefinitions,
    RangeConstraintPatternDefinition.acceptedPatterns
  )
  const parsed: unknown[] = []
  const failed: string[] = []
  parser.parseInput(
    input,
    (_part: string, value: unknown) => parsed.push(value),
    (part: string) => failed.push(part)
  )
  return { parsed, failed }
}

describe('InputParser (range constraints)', () => {
  it('joins spaces inside a range, including before the closing bracket', () => {
    expect(parse('[ 10 - 20 ]')).toEqual({
      parsed: [
        {
          and: [
            { op: '>=', value: 10 },
            { op: '<=', value: 20 },
          ],
        },
      ],
      failed: [],
    })
    expect(parse('[10-20 [').failed).toEqual([])
  })

  it('keeps a range that follows another expression separate', () => {
    expect(parse('>50 [10-20]')).toEqual({
      parsed: [
        { op: '>', value: 50 },
        {
          and: [
            { op: '>=', value: 10 },
            { op: '<=', value: 20 },
          ],
        },
      ],
      failed: [],
    })
    expect(parse('5 ]10-20[').failed).toEqual([])
  })
})
