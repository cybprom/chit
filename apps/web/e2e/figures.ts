import { expect, type Page } from '@playwright/test'

// Assertion 25: a digit that sits in a column, aligns with another row or changes in place is
// set in the figures face. Checked on every element whose own text is only digits, separators
// or a currency symbol.
export async function expectFiguresFace(page: Page): Promise<void> {
  const offenders = await page.evaluate(() => {
    const figure = /^(?:Fr|[\d€$£¥₹.,:/'%+−\s])+$/
    const marked = /[\d€$£¥₹]|^Fr$|^\.$/
    return [...document.querySelectorAll('body *')]
      .filter((el) => getComputedStyle(el).display !== 'none')
      .map((el) => ({
        el,
        text: [...el.childNodes]
          .filter((n) => n.nodeType === Node.TEXT_NODE)
          .map((n) => n.textContent ?? '')
          .join('')
          .trim(),
      }))
      .filter(({ text }) => text !== '' && figure.test(text) && marked.test(text))
      .map(({ el, text }) => ({ text, family: (getComputedStyle(el).fontFamily.split(',')[0] ?? '').replaceAll('"', '').trim() }))
      .filter(({ family }) => family !== 'Roboto Flex')
      .map(({ text, family }) => `"${text}" in ${family}`)
  })
  expect(offenders, 'digits set in a face other than Roboto Flex (assertion 25)').toEqual([])
}
