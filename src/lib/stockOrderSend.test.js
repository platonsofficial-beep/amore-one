/**
 * @vitest-environment jsdom
 */
import { describe, expect, it, vi } from 'vitest'
import {
  buildStockOrderMailtoUrl,
  buildStockOrderPrintHtml,
  buildStockOrderSendMessage,
  buildStockOrderSendSubject,
  buildStockOrderViberUrl,
  buildStockOrderWhatsAppUrl,
  formatStockOrderSenderLine,
  formatStockOrderSendText,
  formatSupplierPhoneDigits,
  isSupplierEmail,
  openStockOrderExternalLink,
  openStockOrderPrintWindow,
  resolveStockOrderSupplierContact,
  resolveSupplierOrderVenueName,
  stockOrderGreeting,
} from './stockOrderSend'

const order = {
  orderNumber: 12,
  supplier: 'Malakakos AE',
  supplierId: '10',
  expectedDeliveryDate: '2026-10-28',
  notes: 'Leave at the back door',
  items: [
    { itemName: 'KETEL ONE', quantity: 4, unit: 'Bottle', costPrice: 20, totalPrice: 80 },
    { itemName: 'Ice', quantity: 2, unit: 'kg', costPrice: 0, totalPrice: 0 },
  ],
}

describe('stock order send', () => {
  it('matches the supplier by id before the stored name', () => {
    const contact = resolveStockOrderSupplierContact(order, [
      { id: '9', companyName: 'Malakakos AE', email: 'wrong@example.com', phone: '1' },
      { id: '10', companyName: 'Directory name', email: 'orders@malakakos.test', phone: '+357 99 111222' },
    ])
    expect(contact.email).toBe('orders@malakakos.test')
  })

  it('falls back to a case-insensitive supplier name', () => {
    const contact = resolveStockOrderSupplierContact(
      { supplier: 'local wine', supplierId: null },
      [{ id: '4', companyName: 'Local Wine', email: 'local@example.com', phone: '' }],
    )
    expect(contact.id).toBe('4')
  })

  it('formats a supplier-ready order message', () => {
    expect(resolveSupplierOrderVenueName('Workspace', 'AMORE.NICOSIA')).toBe('AMORE.NICOSIA')
    expect(resolveSupplierOrderVenueName('Workspace', 'Workspace not set')).toBe('')
    expect(stockOrderGreeting('el-GR')).toBe('Καλησπέρα,')
    expect(stockOrderGreeting('en-GB')).toBe('Hello,')
    expect(buildStockOrderSendSubject(order, 'Workspace')).toBe('Order #0012 · ONE')
    expect(buildStockOrderSendSubject(order, 'AMORE.NICOSIA')).toBe('AMORE.NICOSIA – Order #0012 · ONE')
    const text = formatStockOrderSendText(order, {
      supplierName: 'Directory name',
      venueName: 'AMORE.NICOSIA',
      includeCost: true,
      language: 'en',
    })
    expect(text.startsWith('ONE — Order #0012\n────────────────\n\nHello,\n\nWe would like to order the following from Directory name for AMORE.NICOSIA:')).toBe(true)
    expect(text).not.toContain('Expected:')
    expect(text.match(/Requested delivery: 28 Oct 2026/g)).toHaveLength(1)
    expect(text).toContain('1. KETEL ONE\n   4 Bottles × €20.00 = €80.00')
    expect(text).toContain('2. Ice\n   2 kg')
    expect(text).not.toContain('Ice ×')
    expect(text).toContain('Total: €80.00')
    expect(text).toContain('Notes: Leave at the back door')
    expect(text).toContain('Thank you,\nAMORE.NICOSIA')
    expect(text.trimEnd().endsWith('Sent with ONE · onehospitality.app')).toBe(true)
    expect(buildStockOrderSendMessage(order, {
      venueName: 'AMORE.NICOSIA',
      includeCost: true,
      language: 'el',
    })).toMatch(/^ONE — Παραγγελία #0012\n────────────────\n\nΚαλησπέρα,/)
  })

  it('hides a zero total and never prints cost unless the caller includes it', () => {
    const unpriced = {
      ...order,
      items: [{ itemName: 'Ice', quantity: 2, unit: 'kg', costPrice: 0, totalPrice: 0 }],
    }
    const managerText = formatStockOrderSendText(unpriced, {
      venueName: 'Amore',
      includeCost: true,
    })
    expect(managerText).not.toContain('Total:')
    expect(managerText).not.toContain('€')
    const staffText = formatStockOrderSendText(order, {
      venueName: 'Amore',
      includeCost: false,
    })
    expect(staffText).toContain('1. KETEL ONE\n   4 Bottles')
    expect(staffText).not.toContain('€')
    expect(staffText).not.toContain('Total:')
  })

  it('signs off with the stored manager name under the venue, and omits that line when there is no name', () => {
    const po = {
      orderNumber: 2,
      supplier: 'TEST GrokBot Supplier',
      items: [{ itemName: 'TEST GrokBot Cola', quantity: 20, costPrice: 0 }],
    }
    const shared = {
      supplierName: 'TEST GrokBot Supplier',
      venueName: 'AMORE.NICOSIA',
      senderName: 'Platon Sachinis',
      includeCost: true,
    }

    expect(formatStockOrderSenderLine('  Platon Sachinis  ', 'el-GR')).toBe('Στάλθηκε από τον/την Platon Sachinis')
    expect(formatStockOrderSenderLine('Platon Sachinis', 'en-GB')).toBe('Sent by Platon Sachinis')
    expect(formatStockOrderSenderLine('   ', 'el')).toBe('')

    expect(buildStockOrderSendMessage(po, { ...shared, language: 'el' })).toBe(
      [
        'ONE — Παραγγελία #0002',
        '────────────────',
        '',
        'Καλησπέρα,',
        '',
        'Θα θέλαμε να παραγγείλουμε τα παρακάτω από TEST GrokBot Supplier για το AMORE.NICOSIA:',
        '',
        '1. TEST GrokBot Cola',
        '   20',
        '',
        'Ευχαριστούμε,',
        'Platon Sachinis',
        'AMORE.NICOSIA',
        '',
        '────────────────',
        'Στάλθηκε μέσω ONE · onehospitality.app',
      ].join('\n'),
    )
    expect(buildStockOrderSendMessage(po, { ...shared, language: 'en' })).toBe(
      [
        'ONE — Order #0002',
        '────────────────',
        '',
        'Hello,',
        '',
        'We would like to order the following from TEST GrokBot Supplier for AMORE.NICOSIA:',
        '',
        '1. TEST GrokBot Cola',
        '   20',
        '',
        'Thank you,',
        'Platon Sachinis',
        'AMORE.NICOSIA',
        '',
        '────────────────',
        'Sent with ONE · onehospitality.app',
      ].join('\n'),
    )

    const unnamed = formatStockOrderSendText(po, {
      supplierName: 'TEST GrokBot Supplier',
      venueName: 'Workspace',
      senderName: '',
      language: 'el',
    })
    expect(unnamed).not.toContain('Στάλθηκε από')
    expect(unnamed).not.toContain('Sent by')
    expect(unnamed).not.toContain('Workspace')
    expect(unnamed).toContain('1. TEST GrokBot Cola\n   20')
    expect(unnamed.trimEnd().endsWith('Στάλθηκε μέσω ONE · onehospitality.app')).toBe(true)
  })

  it('opens https links with an anchor click and prints from an iframe', () => {
    const click = vi.fn()
    const originalCreate = document.createElement.bind(document)
    const print = vi.fn()
    const write = vi.fn()
    vi.spyOn(document, 'createElement').mockImplementation((tag) => {
      if (tag === 'a') {
        const anchor = originalCreate('a')
        anchor.click = click
        return anchor
      }
      if (tag === 'iframe') {
        const frame = originalCreate('iframe')
        Object.defineProperty(frame, 'contentDocument', {
          configurable: true,
          value: { open: vi.fn(), write, close: vi.fn() },
        })
        Object.defineProperty(frame, 'contentWindow', {
          configurable: true,
          value: { focus: vi.fn(), print, addEventListener: vi.fn() },
        })
        return frame
      }
      return originalCreate(tag)
    })
    const open = vi.spyOn(window, 'open').mockReturnValue(null)
    expect(openStockOrderExternalLink('https://wa.me/357')).toBe(true)
    expect(open).not.toHaveBeenCalled()
    expect(click).toHaveBeenCalled()
    expect(openStockOrderPrintWindow('<p>Order</p>')).toBe(true)
    expect(open).not.toHaveBeenCalled()
    expect(write).toHaveBeenCalledWith('<p>Order</p>')
    expect(print).toHaveBeenCalled()
    open.mockRestore()
    document.createElement.mockRestore()
  })

  it('builds mailto, WhatsApp, and Viber links from contact details', () => {
    expect(isSupplierEmail('orders@malakakos.test')).toBe(true)
    expect(isSupplierEmail('not-an-email')).toBe(false)
    expect(formatSupplierPhoneDigits('+357 99-111 222')).toBe('35799111222')
    expect(formatSupplierPhoneDigits('00357 99 111222')).toBe('35799111222')

    const mailto = buildStockOrderMailtoUrl('orders@malakakos.test', {
      subject: 'Amore order #0012',
      body: 'Supplier: Directory name',
    })
    expect(mailto.startsWith('mailto:orders@malakakos.test?')).toBe(true)
    expect(decodeURIComponent(mailto.replace(/\+/g, ' '))).toContain('subject=Amore order #0012')
    expect(buildStockOrderMailtoUrl('')).toBe('')

    const whatsapp = buildStockOrderWhatsAppUrl('+357 99 111222', 'Amore order #0012')
    expect(whatsapp).toBe(`https://wa.me/35799111222?text=${encodeURIComponent('Amore order #0012')}`)
    expect(buildStockOrderWhatsAppUrl('')).toBe('')

    expect(buildStockOrderViberUrl('Hello & co')).toBe(`viber://forward?text=${encodeURIComponent('Hello & co')}`)
  })

  it('escapes printable order html', () => {
    const html = buildStockOrderPrintHtml({
      title: 'Order <1>',
      body: 'Notes: 2 < 3 & "cold"',
    })
    expect(html).toContain('<title>Order &lt;1&gt;</title>')
    expect(html).toContain('Notes: 2 &lt; 3 &amp; &quot;cold&quot;')
    expect(html).not.toContain('2 < 3')
  })
})

describe('send links encode spaces as %20, never "+" (iOS Mail)', () => {
  const subject = 'SENTIO.NICOSIA – Order #0011'
  const body = 'Καλησπέρα,\n\n2 × Rum — €10.50 each\nRequested delivery: 31 Oct 2026'

  it('mailto uses percent-encoding with CRLF line breaks', async () => {
    const { buildStockOrderMailtoUrl } = await import('./stockOrderSend.js')
    const url = buildStockOrderMailtoUrl('orders@lanitis.com.cy', { subject, body })
    const query = url.split('?')[1]
    expect(query).not.toContain('+')
    expect(query).toContain('subject=SENTIO.NICOSIA%20%E2%80%93%20Order%20%230011')
    expect(query).toContain('%0D%0A')
    const params = Object.fromEntries(query.split('&').map((p) => p.split('=')))
    expect(decodeURIComponent(params.subject)).toBe(subject)
    expect(decodeURIComponent(params.body)).toBe(body.replace(/\n/g, '\r\n'))
  })

  it('WhatsApp and Viber links have no "+" for spaces', async () => {
    const { buildStockOrderWhatsAppUrl, buildStockOrderViberUrl } = await import('./stockOrderSend.js')
    for (const url of [buildStockOrderWhatsAppUrl('+357 99 123456', body), buildStockOrderViberUrl(body)]) {
      const text = url.split('text=')[1]
      expect(text).not.toContain('+')
      expect(decodeURIComponent(text)).toBe(body)
    }
  })

  it('prints the delivery date once, as "Requested delivery", only when set', async () => {
    const { formatStockOrderSendText } = await import('./stockOrderSend.js')
    const withDate = formatStockOrderSendText({ expectedDeliveryDate: '2026-10-31', items: [] }, { venueName: 'SENTIO.NICOSIA' })
    expect(withDate).not.toContain('Expected:')
    expect(withDate.match(/Requested delivery:/g)).toHaveLength(1)
    const noDate = formatStockOrderSendText({ items: [] }, { venueName: 'SENTIO.NICOSIA' })
    expect(noDate).not.toMatch(/Requested delivery|Expected/)
  })
})

describe('ONE branding', () => {
  it('bolds the header and total on WhatsApp only', async () => {
    const { formatStockOrderSendText } = await import('./stockOrderSend.js')
    const wa = formatStockOrderSendText(order, { supplierName: 'Malakakos AE', venueName: 'Amore', includeCost: true, language: 'el', channel: 'whatsapp' })
    expect(wa.startsWith('*ONE — Παραγγελία #0012*')).toBe(true)
    expect(wa).toContain('*Σύνολο: €80.00*')
    expect(wa.trimEnd().endsWith('Στάλθηκε μέσω ONE · onehospitality.app')).toBe(true)
    const mail = formatStockOrderSendText(order, { supplierName: 'Malakakos AE', venueName: 'Amore', includeCost: true, language: 'el' })
    expect(mail).not.toContain('*ONE')
  })

  it('prints with ONE branding and the app language', async () => {
    const { buildStockOrderPrintHtml } = await import('./stockOrderSend.js')
    const html = buildStockOrderPrintHtml({ title: 'Παραγγελία #0012', body: 'x', language: 'el' })
    expect(html).toContain('<html lang="el">')
    expect(html).toContain('<div class="brand">ONE</div>')
  })
})

describe('product lines spacing', () => {
  it('puts one blank line between product lines', async () => {
    const { formatStockOrderSendText } = await import('./stockOrderSend.js')
    const text = formatStockOrderSendText({ items: [
      { itemName: 'Rum', quantity: 2, unit: 'bottle' },
      { itemName: 'Gin', quantity: 1, unit: 'bottle' },
    ] })
    expect(text).toMatch(/1\. Rum\n   [^\n]*\n\n2\. Gin/)
    expect(text).not.toMatch(/Rum\n\n\n/)
  })
})
