function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function wrapEmailLayout({ badge, heading, bodyHtml, footerNote }) {
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeHtml(heading)}</title>
</head>
<body style="margin:0;padding:0;background-color:#f6f1e7;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#1f2937;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="background-color:#f6f1e7;padding:32px 16px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="max-width:560px;background-color:#ffffff;border-radius:16px;overflow:hidden;border:1px solid #eadfcd;box-shadow:0 10px 30px rgba(17,17,17,0.08);">
          <tr>
            <td align="center" style="background-color:#111111;padding:28px 24px 24px;border-bottom:3px solid #c5932a;">
              <div style="font-size:11px;letter-spacing:3px;text-transform:uppercase;color:#d4af37;font-weight:700;margin-bottom:6px;">${escapeHtml(badge)}</div>
              <div style="font-family:Georgia,'Times New Roman',serif;font-size:26px;font-weight:700;color:#ffffff;letter-spacing:0.5px;">Anmol VideoGraphy</div>
              <div style="font-size:12px;color:#a1a1aa;margin-top:4px;letter-spacing:0.4px;">Wedding Studio &amp; Management</div>
            </td>
          </tr>
          <tr>
            <td style="padding:32px 28px 24px;">
              <h1 style="margin:0 0 14px;font-family:Georgia,'Times New Roman',serif;font-size:22px;line-height:1.3;color:#111827;text-align:center;">${escapeHtml(heading)}</h1>
              ${bodyHtml}
            </td>
          </tr>
          <tr>
            <td style="padding:18px 28px 24px;background-color:#fcfaf5;border-top:1px solid #f0e8d8;text-align:center;">
              <p style="margin:0;font-size:12px;line-height:1.6;color:#6b7280;">${escapeHtml(footerNote)}</p>
              <p style="margin:8px 0 0;font-size:11px;color:#9ca3af;">Anmol VideoGraphy &bull; Capturing Eternal Memories</p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

function buildBookingEmailHtml({ badge, heading, intro, bookingRef, rows = [], footerNote }) {
  const rowsHtml = rows
    .filter(([, value]) => value !== undefined && value !== null && String(value).trim() !== '')
    .map(([label, value]) => `
      <tr>
        <td style="padding:9px 12px;border-bottom:1px solid #f0e8d8;font-size:13px;color:#6b7280;width:38%;vertical-align:top;">${escapeHtml(label)}</td>
        <td style="padding:9px 12px;border-bottom:1px solid #f0e8d8;font-size:13px;color:#111827;font-weight:600;vertical-align:top;">${escapeHtml(value)}</td>
      </tr>
    `)
    .join('');

  const refHtml = bookingRef ? `
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="margin:0 0 20px;">
      <tr>
        <td align="center" style="background-color:#fcf8ee;border:1.5px dashed #c5932a;border-radius:12px;padding:16px;">
          <div style="font-size:11px;letter-spacing:2px;text-transform:uppercase;color:#9a6f14;font-weight:700;margin-bottom:6px;">Booking Reference</div>
          <div style="font-family:'SFMono-Regular',Consolas,'Liberation Mono',Menlo,monospace;font-size:24px;font-weight:700;letter-spacing:3px;color:#111111;user-select:all;-webkit-user-select:all;-moz-user-select:all;">${escapeHtml(bookingRef)}</div>
        </td>
      </tr>
    </table>
  ` : '';

  const detailsHtml = rowsHtml ? `
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="border:1px solid #f0e8d8;border-radius:10px;overflow:hidden;border-collapse:collapse;">
      ${rowsHtml}
    </table>
  ` : '';

  return wrapEmailLayout({
    badge,
    heading,
    bodyHtml: `
      <p style="margin:0 0 20px;font-size:15px;line-height:1.6;color:#4b5563;text-align:center;">${escapeHtml(intro)}</p>
      ${refHtml}
      ${detailsHtml}
    `,
    footerNote,
  });
}

function buildActionEmailHtml({ badge, heading, paragraphs = [], highlightLabel, highlightValue, actions = [], footerNote }) {
  const paragraphsHtml = paragraphs
    .map((p) => `<p style="margin:0 0 14px;font-size:15px;line-height:1.6;color:#4b5563;text-align:center;">${escapeHtml(p)}</p>`)
    .join('');

  const highlightHtml = highlightValue ? `
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="margin:0 0 20px;">
      <tr>
        <td align="center" style="background-color:#fcf8ee;border:1.5px dashed #c5932a;border-radius:12px;padding:16px;">
          ${highlightLabel ? `<div style="font-size:11px;letter-spacing:2px;text-transform:uppercase;color:#9a6f14;font-weight:700;margin-bottom:6px;">${escapeHtml(highlightLabel)}</div>` : ''}
          <div style="font-size:16px;font-weight:700;color:#111111;word-break:break-all;"><a style="color:#111111;text-decoration:none;cursor:text;">${escapeHtml(highlightValue)}</a></div>
        </td>
      </tr>
    </table>
  ` : '';

  const actionsHtml = actions.length ? `
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="margin:22px 0 8px;">
      <tr>
        <td align="center">
          ${actions.map((act) => {
            const bg = act.variant === 'danger' ? '#b91c1c' : act.variant === 'success' ? '#15803d' : '#c5932a';
            return `<a href="${escapeHtml(act.url)}" style="display:inline-block;margin:6px 6px;padding:13px 22px;background-color:${bg};color:#ffffff;text-decoration:none;font-size:14px;font-weight:700;border-radius:9999px;">${escapeHtml(act.label)}</a>`;
          }).join('')}
        </td>
      </tr>
    </table>
  ` : '';

  return wrapEmailLayout({
    badge,
    heading,
    bodyHtml: `${paragraphsHtml}${highlightHtml}${actionsHtml}`,
    footerNote,
  });
}

module.exports = {
  escapeHtml,
  buildBookingEmailHtml,
  buildActionEmailHtml,
};
