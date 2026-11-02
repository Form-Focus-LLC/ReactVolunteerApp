// Email markup and visual design adapted from the user's supplied Field Notes files.
import { emailUrl } from './newsletterDocument';
import { validateFieldNotes, type FieldNotesSection, type FieldNotesDocument } from './fieldNotes';
type FieldNotesRenderData = FieldNotesDocument & { subject: string; preheader: string; unsubscribe: string };

const labels: Record<string, string>={event:'Event invitation',impact:'Impact snapshot',update:'Project update',spotlight:'Volunteer / partner spotlight',announcement:'Announcement / training',support:'Ways to help',photo:'Photo story',resources:'Resources & links'};
const escapeHTML=(value: unknown)=>String(value??'').replace(/[&<>"'{}]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;','{':'&#123;','}':'&#125;'} as Record<string, string>)[c]);
const lineBreaks=(value: unknown)=>escapeHTML(value).replace(/\n/g,'<br>');
function isURL(value: unknown,image=false){if(!value)return false;try{emailUrl(value,image);return true;}catch{return false;}}
function isPlaceholder(value: string){return /^\[[A-Z][A-Z0-9_]*\]$/.test(value||'');}
function linkURL(value: string,preview: boolean){if(isURL(value))return escapeHTML(value);if(!preview&&isPlaceholder(value))return escapeHTML(value);return '#';}
function paragraphs(value: string,color='#47403a'){return String(value||'').split(/\n\s*\n/).filter(Boolean).map(p=>`<p style="margin:0 0 14px;color:${color};font-family:Arial,Helvetica,sans-serif;font-size:16px;line-height:25px;mso-line-height-rule:at-least;overflow-wrap:anywhere;">${lineBreaks(p)}</p>`).join('');}
function button(label: string,url: string,preview: boolean){if(!label||!url)return '';return `<table role="presentation" border="0" cellpadding="0" cellspacing="0" style="margin-top:20px;"><tr><td bgcolor="#2f5137" style="background-color:#2f5137;border-radius:7px;mso-padding-alt:13px 20px;"><a href="${linkURL(url,preview)}" target="_blank" style="display:inline-block;background-color:#2f5137;color:#fffdf9;border:1px solid #2f5137;border-radius:7px;padding:13px 20px;font-family:Arial,Helvetica,sans-serif;font-size:15px;font-weight:bold;line-height:20px;text-decoration:none;mso-padding-alt:0;">${escapeHTML(label)}</a></td></tr></table>`;}
function sectionHTML(s: FieldNotesSection,preview: boolean){
 const bg=s.type==='event'?'#eef4ec':s.type==='support'?'#fbf5e6':'#fffdf9';
 const accent=s.type==='update'?'#395b71':s.type==='spotlight'?'#7f3f26':s.type==='announcement'?'#745514':'#2f5137';
 let content=`<p style="margin:0 0 10px;font-size:11px;line-height:17px;font-weight:bold;letter-spacing:1.6px;color:${accent};">${escapeHTML(s.eyebrow||labels[s.type])}</p><h2 style="margin:0 0 14px;font-family:Arial,Helvetica,sans-serif;font-size:25px;line-height:31px;letter-spacing:-.5px;font-weight:bold;color:#2f2a26;overflow-wrap:anywhere;">${escapeHTML(s.title)}</h2>`;
 if(s.type==='event'){
  content+=paragraphs(s.body);
  content+=`<p style="margin:18px 0 6px;color:#24402c;font-size:15px;line-height:23px;"><strong>When</strong><br>${lineBreaks(s.date)}</p><p style="margin:0 0 8px;color:#24402c;font-size:15px;line-height:23px;"><strong>Where</strong><br>${lineBreaks(s.location)}</p>`;
  if(s.bring)content+=`<p style="margin:12px 0 0;color:#47403a;font-size:14px;line-height:22px;">${lineBreaks(s.bring)}</p>`;
  content+=button(s.button,s.url,preview);
 }else if(s.type==='impact'){
  content+=paragraphs(s.body);
  if(s.period)content+=`<p style="margin:0 0 14px;color:#5d5449;font-size:12px;line-height:18px;">${escapeHTML(s.period)}</p>`;
  content+='<table role="presentation" width="100%" border="0" cellpadding="0" cellspacing="0" style="border-collapse:collapse;">';
  for(let i=1;i<=3;i++)if(s['label'+i]||s['value'+i])content+=`<tr><td width="27%" valign="top" style="padding:12px 12px 12px 0;border-top:1px solid #e8e1d5;font-size:27px;line-height:32px;letter-spacing:-.6px;font-weight:bold;color:#2f5137;overflow-wrap:anywhere;">${escapeHTML(s['value'+i])}</td><td valign="middle" style="padding:12px 0;border-top:1px solid #e8e1d5;font-size:15px;line-height:22px;color:#47403a;overflow-wrap:anywhere;">${escapeHTML(s['label'+i])}</td></tr>`;
  content+='</table>';
 }else if(s.type==='photo'){
  if(isURL(s.image,true)&&s.alt?.trim())content+=`<img src="${escapeHTML(s.image)}" width="528" alt="${escapeHTML(s.alt)}" style="display:block;width:100%;max-width:528px;height:auto;border:0;border-radius:6px;background-color:#eef4ec;">`;
  else content+='<p style="margin:0;padding:40px 20px;text-align:center;background-color:#eef4ec;color:#2f5137;font-size:15px;line-height:24px;">[Add a public HTTPS photo URL and descriptive alt text, or hide this section.]</p>';
  if(s.caption)content+=`<p style="margin:12px 0 0;color:#5d5449;font-size:13px;line-height:21px;">${lineBreaks(s.caption)}</p>`;
 }else if(s.type==='resources'){
  for(let i=1;i<=3;i++)if(s['label'+i])content+=`<p style="margin:0 0 12px;font-size:16px;line-height:24px;"><a href="${linkURL(s['url'+i],preview)}" style="color:#2e4959;text-decoration:underline;">${escapeHTML(s['label'+i])}</a></p>`;
 }else{content+=paragraphs(s.body);content+=button(s.button,s.url,preview);}
 return `<!-- BEGIN OPTIONAL SECTION: ${labels[s.type]} -->\n<tr><td class="outer-pad" style="padding:0 24px 16px;"><table role="presentation" width="100%" border="0" cellpadding="0" cellspacing="0"><tr><td class="card-pad" bgcolor="${bg}" style="padding:28px 32px;background-color:${bg};border:1px solid #e8e1d5;border-radius:12px;">${content}</td></tr></table></td></tr>\n<!-- END OPTIONAL SECTION -->`;
}
function renderEmail(d: FieldNotesRenderData,preview=false){
 const brand=isURL(d.logo,true)&&d.logoAlt?.trim()?`<img src="${escapeHTML(d.logo)}" width="144" alt="${escapeHTML(d.logoAlt)}" style="display:block;width:144px;max-width:100%;height:auto;border:0;margin:0 0 14px;">`:'';
 const optionalLinks=[d.contact?`<a href="${linkURL(d.contact,preview)}" style="color:#2f5137;text-decoration:underline;">Contact us</a>`:'',d.preferences?`<a href="${linkURL(d.preferences,preview)}" style="color:#2f5137;text-decoration:underline;">Email preferences</a>`:'',d.archive?`<a href="${linkURL(d.archive,preview)}" style="color:#2f5137;text-decoration:underline;">Past issues</a>`:''].filter(Boolean);
 return `<!doctype html>
<html lang="en" xmlns="http://www.w3.org/1999/xhtml" xmlns:o="urn:schemas-microsoft-com:office:office">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="x-apple-disable-message-reformatting"><meta name="format-detection" content="telephone=no,date=no,address=no,email=no"><title>${escapeHTML(d.subject)}</title>
<!--[if mso]><xml><o:OfficeDocumentSettings><o:PixelsPerInch>96</o:PixelsPerInch></o:OfficeDocumentSettings></xml><![endif]-->
<style>body{margin:0!important;padding:0!important;width:100%!important}table{mso-table-lspace:0pt;mso-table-rspace:0pt}td{overflow-wrap:anywhere}a[x-apple-data-detectors]{color:inherit!important;text-decoration:none!important}@media screen and (max-width:620px){.email-wrap{width:100%!important}.outer-pad{padding-left:12px!important;padding-right:12px!important}.card-pad{padding:24px 20px!important}.hero-pad{padding:30px 24px!important}.hero-title{font-size:34px!important;line-height:38px!important}.intro-pad{padding:28px 28px 14px!important}.brand-pad{padding:24px 28px!important}.footer-pad{padding:24px 28px 32px!important}}</style></head>
<body style="margin:0;padding:0;background-color:#f4f0e8;color:#2f2a26;font-family:Arial,Helvetica,sans-serif;">
<!-- Replace bracketed fields and provider-specific subscription URLs before sending. -->
<div style="display:none;font-size:1px;line-height:1px;max-height:0;max-width:0;opacity:0;overflow:hidden;mso-hide:all;">${escapeHTML(d.preheader)}${'&#847; &zwnj; &nbsp; '.repeat(20)}</div>
<table role="presentation" width="100%" border="0" cellpadding="0" cellspacing="0" bgcolor="#f4f0e8" style="background-color:#f4f0e8;"><tr><td align="center" style="padding:24px 0;">
<!--[if mso]><table role="presentation" width="640" border="0" cellpadding="0" cellspacing="0"><tr><td><![endif]-->
<table role="presentation" class="email-wrap" width="100%" border="0" cellpadding="0" cellspacing="0" style="width:100%;max-width:640px;border-collapse:separate;background-color:#faf8f4;" bgcolor="#faf8f4">
<!-- BEGIN MASTHEAD -->
<tr><td class="brand-pad" style="padding:28px 40px 22px;">${brand}<p style="margin:0 0 4px;font-size:17px;line-height:24px;font-weight:bold;color:#2f5137;">${escapeHTML(d.organization)}</p><p style="margin:0;font-size:12px;line-height:19px;color:#5d5449;">${escapeHTML(d.tagline)}</p></td></tr>
<tr><td class="hero-pad" bgcolor="#24402c" style="padding:36px 40px 38px;background-color:#24402c;background-image:linear-gradient(115deg,#1f2e25 0%,#2f5137 65%,#574010 100%);"><p style="margin:0 0 9px;font-size:12px;line-height:18px;font-weight:bold;letter-spacing:3px;color:#f6e9c6;">${escapeHTML(d.publication)}</p><p style="margin:0 0 25px;font-size:12px;line-height:18px;color:#dbe8d6;">${escapeHTML(d.issue)}</p><h1 class="hero-title" style="margin:0 0 18px;font-family:Arial,Helvetica,sans-serif;font-size:43px;line-height:47px;letter-spacing:-1.7px;font-weight:bold;color:#fffdf9;">${lineBreaks(d.headline)}</h1><p style="margin:0;max-width:440px;font-size:16px;line-height:25px;color:#eef4ec;">${lineBreaks(d.deck)}</p></td></tr>
<tr><td height="5" bgcolor="#cfa232" style="height:5px;font-size:0;line-height:5px;background-color:#cfa232;">&nbsp;</td></tr>
<!-- END MASTHEAD -->
<tr><td class="intro-pad" style="padding:32px 40px 18px;"><p style="margin:0 0 12px;font-size:17px;line-height:25px;font-weight:bold;color:#2f2a26;">${escapeHTML(d.greeting)}</p>${paragraphs(d.intro)}</td></tr>
${d.sections.filter(s=>s.enabled).map(s=>sectionHTML(s,preview)).join('\n')}
<tr><td class="intro-pad" style="padding:14px 40px 26px;">${paragraphs(d.closing)}<p style="margin:0;font-size:15px;line-height:24px;font-weight:bold;color:#2f5137;">${lineBreaks(d.signature)}</p></td></tr>
<!-- KEEP FOOTER: organization details and unsubscribe -->
<tr><td class="footer-pad" bgcolor="#e8e1d5" style="padding:28px 40px 32px;background-color:#e8e1d5;"><p style="margin:0 0 8px;font-size:14px;line-height:22px;font-weight:bold;color:#2f5137;">${escapeHTML(d.organization)}</p><p style="margin:0 0 12px;font-size:12px;line-height:20px;color:#47403a;">${lineBreaks(d.mailingAddress)}</p><p style="margin:0 0 12px;font-size:13px;line-height:22px;"><a href="${linkURL(d.website,preview)}" style="color:#2f5137;text-decoration:underline;">Visit our website</a>${optionalLinks.length?' &nbsp;·&nbsp; '+optionalLinks.join(' &nbsp;·&nbsp; '):''}</p><p style="margin:0 0 10px;font-size:12px;line-height:20px;color:#47403a;">${escapeHTML(d.subscriptionReason)}</p><p style="margin:0;font-size:12px;line-height:20px;"><a href="${linkURL(d.unsubscribe,preview)}" style="color:#2f5137;text-decoration:underline;">Unsubscribe from this newsletter</a></p></td></tr>
</table><!--[if mso]></td></tr></table><![endif]-->
</td></tr></table></body></html>`;
}

export function fieldNotesEmail(input: unknown, subject: string, previewText: string, subscriber = false): string {
 const data = validateFieldNotes(input);
 const html = renderEmail({ ...data, subject, preheader: previewText, unsubscribe: '[UNSUBSCRIBE_URL]' });
 return html.replace('href="[UNSUBSCRIBE_URL]"', subscriber ? 'href="{{ contact.NEWSLETTER_UNSUBSCRIBE_URL }}"' : 'href="#"');
}
