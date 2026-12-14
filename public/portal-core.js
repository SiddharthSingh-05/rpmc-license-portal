// portal-core.js - the rules for license data, shared by the server (db.js)
// and the one-file website. It works on one "dataset" object:
//   { companies, admins, contacts, licenses, activity, tickets, messages }
// Every row of your Excel license sheet is one row in "activity" (License_Activity).
// "licenses" (License_Master) has one row per Oracle UID, worked out from its activity rows.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.PortalCore = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // License count rule: User Type 01:01 = 1 license, 01:02 = half a license
  const countedAs = (t) => (t === '01:01' ? 1 : t === '01:02' ? 0.5 : 0);

  // The form fields = the columns of the Excel license sheet, in the same order.
  // [field in the database, column name in the Excel sheet, max length]
  const ENTRY_FIELDS = [
    ['Request_ID', 'Request ID', 30],
    ['Description', 'Description', 200],
    ['Company_ID', 'Company Name', 10],
    ['Region', 'Region', 50],
    ['Contact_Person', 'Contact Person Name', 150],
    ['Contact_No', 'Contact Number', 30],
    ['Contact_Email', 'Email ID', 150],
    ['FY', 'Financial Year', 10],
    ['Month', 'Month', 10],
    ['Activity_Type', 'License Type', 30],
    ['Oracle_UID', 'Oracle UID', 30],
    ['Server_ID', 'Server ID (SID)', 30],
    ['Status', 'License Status', 10],
    ['Product', 'Product', 20],
    ['Product_Version', 'Product Version', 20],
    ['DB_Type', 'Database Type', 50],
    ['DB_Version', 'Database Version', 20],
    ['WLS_Version', 'WebLogic Server (WLS) Version', 20],
    ['User_Type', 'User Type (License / User)', 10],
    ['License_Count', 'License Count', 10],
    ['Date_Opened', 'Date Opened', 10],
    ['Date_Closed', 'Date Closed', 10],
    ['From_User', 'Old User / Existing User', 150],
    ['To_User_Name', 'New User', 150],
    ['License_User_Name', 'License User Name', 150],
    ['User_Contact_No', 'User Contact Number', 30],
    ['User_Email', 'User Email ID', 150],
    ['Work_Status', 'Work Status', 20],
    ['Notes', 'Notes', 1000],
  ];
  const CHOICES = {
    Status: ['Active', 'Inactive'],
    Product: ['PPM', 'EPPM', 'EPPM+PPM'],
    Activity_Type: ['New', 'Re-Installation', 'Shifting', 'Enhancement'],
    User_Type: ['01:01', '01:02'],
    Work_Status: ['Pending', 'Close'],
    DB_Type: ['Standalone', 'MSSQL', 'Oracle'],
    Month: ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'],
  };

  const txt = (v) => (v == null ? '' : String(v)).trim();
  const lower = (v) => txt(v).toLowerCase();
  const isDate = (v) => /^\d{4}-\d{2}-\d{2}$/.test(v);
  const pad = (n, w) => String(n).padStart(w, '0');
  const nextId = (rows, field, prefix, width) => {
    const max = Math.max(0, ...rows.map((r) => Number(String(r[field] || '').replace(/\D/g, '')) || 0));
    return prefix + pad(max + 1, width);
  };
  // Product read from a Description such as "EPPM + PPM Installation"
  function productFromDescription(desc) {
    const d = txt(desc).toUpperCase().replace(/\s/g, '');
    if (!d) return null;
    return d.includes('EPPM+PPM') || d.includes('PPM+EPPM') ? 'EPPM+PPM' : d.includes('EPPM') ? 'EPPM' : d.includes('PPM') ? 'PPM' : null;
  }
  const normProduct = (p) => { const v = txt(p).toUpperCase().replace(/\s/g, ''); return v === 'PPM+EPPM' ? 'EPPM+PPM' : v || null; };
  // Financial year from a date: April 2026 -> 2026-27
  function fyFromDate(d) {
    if (!isDate(d)) return null;
    const y = Number(d.slice(0, 4)), m = Number(d.slice(5, 7));
    const s = m >= 4 ? y : y - 1;
    return `${s}-${String(s + 1).slice(2)}`;
  }
  const monthFromDate = (d) => (isDate(d) ? CHOICES.Month[Number(d.slice(5, 7)) - 1] : null);
  // Work status is Pending or Close (older rows said Open / Closed)
  const normWork = (w) => { const v = lower(w); return !v ? null : v.startsWith('clos') ? 'Close' : 'Pending'; };
  // DB is one of Standalone / MSSQL / Oracle (older rows said STDN, MS SQL EXP)
  const normDb = (v) => { const t = lower(v).replace(/\s/g, ''); return !t ? null : t.includes('sql') ? 'MSSQL' : t.startsWith('ora') ? 'Oracle' : t.startsWith('st') ? 'Standalone' : txt(v); };
  // Automatic numbers, worked out from the FY date (financial year starts in April)
  //   Request ID : R + FY + month + L + running no. in that month  e.g. R2627DECL01
  //   License No : L + FY + FY month (Apr=01) + calendar month (Apr=04) + running no.  e.g. L2627010401
  function idParts(d) {
    if (!isDate(d)) return null;
    const m = Number(d.slice(5, 7)), fy = fyFromDate(d);
    return { fy: fy.slice(2, 4) + fy.slice(5, 7), mon: CHOICES.Month[m - 1].toUpperCase(), fm: pad(((m + 8) % 12) + 1, 2), cm: pad(m, 2) };
  }
  function nextNo(values, prefix) {
    const used = values.filter((v) => v && String(v).toUpperCase().startsWith(prefix)).map((v) => Number(String(v).slice(prefix.length)) || 0);
    return prefix + pad(Math.max(0, ...used) + 1, 2);
  }
  function nextRequestId(activity, d) { const p = idParts(d); return p ? nextNo(activity.map((a) => a.Request_ID), `R${p.fy}${p.mon}L`) : null; }
  function nextLicenseNo(licenses, d) { const p = idParts(d); return p ? nextNo(licenses.map((l) => l.License_No), `L${p.fy}${p.fm}${p.cm}`) : null; }
  const today = () => { const t = new Date(); return `${t.getFullYear()}-${pad(t.getMonth() + 1, 2)}-${pad(t.getDate(), 2)}`; };

  // ---------- reading ----------
  function contactById(ds, id) { return ds.contacts.find((c) => c.Contact_ID === id) || {}; }
  function licenseRows(ds, companyId) {
    return ds.licenses.filter((l) => l.Company_ID === companyId).map((l) => {
      const h = contactById(ds, l.Current_Holder_ID);
      return { ...l, DB_Type: normDb(l.DB_Type), Counted_As: countedAs(l.User_Type), Current_Holder_Name: h.Contact_Name || null, Holder_Email: h.Email || null, Holder_Phone: h.Phone || null };
    }).sort((a, b) => String(a.Oracle_UID).localeCompare(String(b.Oracle_UID)));
  }
  function historyRows(ds, companyId) {
    return ds.activity.filter((a) => a.Company_ID === companyId).sort((x, y) => y.Activity_ID - x.Activity_ID).map((a) => ({
      ...a,
      Work_Status: normWork(a.Work_Status), DB_Type: normDb(a.DB_Type),
      Oracle_UID: (ds.licenses.find((l) => l.License_No === a.License_No) || {}).Oracle_UID || null,
      To_User_Name: contactById(ds, a.To_User_ID).Contact_Name || null,
      Counted_As: countedAs(a.User_Type),
    }));
  }
  function companyData(ds, companyId) {
    const c = ds.companies.find((x) => x.Company_ID === companyId);
    if (!c) return null;
    return {
      company: { Company_ID: c.Company_ID, Company_Name: c.Company_Name, Website: c.Website || null },
      licenses: licenseRows(ds, companyId),
      contacts: ds.contacts.filter((x) => x.Company_ID === companyId),
      history: historyRows(ds, companyId),
    };
  }

  // ---------- checking a form ----------
  // Returns { entry, errors }. entry has clean values for every column.
  function cleanEntry(ds, raw) {
    const e = {}, errors = [];
    ENTRY_FIELDS.forEach(([f, , max]) => { const v = txt(raw[f]).slice(0, max); e[f] = v === '' ? null : v; });
    if (!e.Company_ID || !ds.companies.some((c) => c.Company_ID === e.Company_ID)) errors.push('Choose the company.');
    if (!e.Oracle_UID) errors.push('UID is required.');
    if (!e.Description) errors.push('Description is required.');
    e.Status = CHOICES.Status.includes(e.Status) ? e.Status : 'Active';
    if (e.Product) e.Product = normProduct(e.Product);
    if (e.User_Type && !CHOICES.User_Type.includes(e.User_Type)) errors.push('User Type must be 01:01 or 01:02.');
    ['Date_Opened', 'Date_Closed'].forEach((f) => { if (e[f] && !isDate(e[f])) errors.push(f.replace('_', ' ') + ' must be a date.'); });
    if (e.Date_Opened && e.Date_Closed && e.Date_Closed < e.Date_Opened) errors.push('Date Closed cannot be before Date Opened.');
    if (e.License_Count != null) { const n = Number(e.License_Count); if (!isFinite(n) || n < 0) errors.push('License Count must be a number.'); else e.License_Count = n; }
    if (e.Oracle_UID) e.Oracle_UID = e.Oracle_UID.toUpperCase();
    // FY is picked as a date in the form; FY and Month come from that date
    e.FY_Date = isDate(txt(raw.FY_Date)) ? txt(raw.FY_Date) : null;
    if (raw.FY_Date && !e.FY_Date) errors.push('FY date must be a date.');
    if (e.FY_Date) { e.FY = fyFromDate(e.FY_Date); e.Month = monthFromDate(e.FY_Date); }
    if (!e.FY) e.FY = fyFromDate(e.Date_Opened);
    if (!e.Month) e.Month = monthFromDate(e.Date_Opened);
    if (e.Work_Status) e.Work_Status = normWork(e.Work_Status);
    if (e.DB_Type) e.DB_Type = normDb(e.DB_Type);
    return { entry: e, errors };
  }

  // Find a contact of this company by email or name, or add a new one
  function findOrAddContact(ds, companyId, name, email, phone, role, touched) {
    name = txt(name); email = lower(email); phone = txt(phone);
    if (!name && !email) return null;
    let c = ds.contacts.find((x) => x.Company_ID === companyId && ((email && lower(x.Email) === email) || (name && lower(x.Contact_Name) === lower(name))));
    if (!c) {
      c = { Contact_ID: nextId(ds.contacts, 'Contact_ID', 'P', 3), Company_ID: companyId, Contact_Name: name || email, Role: role, Email: email || null, Phone: phone || null, Oracle_UID_Held: null };
      ds.contacts.push(c);
      touched.contacts.add(c.Contact_ID);
    } else {
      let changed = false;
      if (email && !c.Email) { c.Email = email; changed = true; }
      if (phone && !c.Phone) { c.Phone = phone; changed = true; }
      if (role === 'P6 User' && c.Role === 'IT Support') { c.Role = 'IT Support + P6 User'; changed = true; }
      if (changed) touched.contacts.add(c.Contact_ID);
    }
    return c.Contact_ID;
  }

  // Works out one License_Master row again from all activity rows of that license
  function rebuildLicense(ds, licenseNo, touched) {
    const lic = ds.licenses.find((l) => l.License_No === licenseNo);
    const rows = ds.activity.filter((a) => a.License_No === licenseNo).sort((a, b) => a.Activity_ID - b.Activity_ID);
    if (!lic) return;
    if (!rows.length) { // no rows left: remove the license
      ds.licenses.splice(ds.licenses.indexOf(lic), 1);
      touched.deletedLicenses.add(licenseNo);
      ds.contacts.forEach((c) => { if (c.Oracle_UID_Held === lic.Oracle_UID && c.Company_ID === lic.Company_ID) { c.Oracle_UID_Held = null; touched.contacts.add(c.Contact_ID); } });
      return;
    }
    const lastOf = (f) => { for (let i = rows.length - 1; i >= 0; i--) if (rows[i][f] != null && rows[i][f] !== '') return rows[i][f]; return null; };
    const last = rows[rows.length - 1];
    const prodCol = lastOf('Product');
    lic.Server_ID = lastOf('Server_ID');
    lic.Product_Column = prodCol ? normProduct(prodCol) : null;
    lic.Usage_Product = productFromDescription(last.Description) || lic.Usage_Product || null;
    lic.Product = lic.Product_Column || productFromDescription(rows[0].Description) || lic.Product || null;
    lic.Product_Version = lastOf('Product_Version');
    lic.DB_Type = lastOf('DB_Type');
    lic.DB_Version = lastOf('DB_Version');
    lic.WLS_Version = lastOf('WLS_Version');
    lic.User_Type = lastOf('User_Type');
    const oldHolder = lic.Current_Holder_ID;
    lic.Current_Holder_ID = lastOf('To_User_ID'); // an entry without a New User keeps the user before it
    lic.Current_Status = last.Status || 'Active';
    lic.First_Installed = rows.map((r) => r.Date_Opened).filter(Boolean).sort()[0] || null;
    lic.Last_Updated = last.Date_Closed || last.Date_Opened || lic.Last_Updated || null;
    touched.licenses.add(licenseNo);
    // Who holds this UID now
    ds.contacts.forEach((c) => {
      if (c.Company_ID !== lic.Company_ID) return;
      const shouldHold = c.Contact_ID === lic.Current_Holder_ID && lic.Current_Status === 'Active';
      if (shouldHold && c.Oracle_UID_Held !== lic.Oracle_UID) { c.Oracle_UID_Held = lic.Oracle_UID; touched.contacts.add(c.Contact_ID); }
      if (!shouldHold && c.Oracle_UID_Held === lic.Oracle_UID) { c.Oracle_UID_Held = null; touched.contacts.add(c.Contact_ID); }
    });
    if (oldHolder && oldHolder !== lic.Current_Holder_ID) touched.contacts.add(oldHolder);
  }

  const newTouched = () => ({ activity: new Set(), licenses: new Set(), contacts: new Set(), deletedActivity: new Set(), deletedLicenses: new Set() });
  const plain = (t) => Object.fromEntries(Object.entries(t).map(([k, v]) => [k, [...v]]));

  // Add a new entry (activityId empty) or change an existing one.
  // options.closeOlder: when this entry is Active, older Active entries of the same UID become Inactive.
  function saveEntry(ds, raw, activityId, options) {
    options = options || {};
    const { entry: e, errors } = cleanEntry(ds, raw);
    const existing = activityId != null ? ds.activity.find((a) => a.Activity_ID === Number(activityId)) : null;
    if (activityId != null && !existing) errors.push('This entry no longer exists.');
    if (errors.length) return { errors };
    const touched = newTouched();
    const companyId = e.Company_ID;

    // License (one per UID per company)
    let lic = ds.licenses.find((l) => l.Company_ID === companyId && lower(l.Oracle_UID) === lower(e.Oracle_UID));
    const otherCompany = ds.licenses.find((l) => l.Company_ID !== companyId && lower(l.Oracle_UID) === lower(e.Oracle_UID));
    if (otherCompany) return { errors: [`UID ${e.Oracle_UID} already belongs to another company.`] };
    // Each kind of entry has its own rules: New = new UID, Existing / Shifting = a UID the company already has
    const mode = options.mode;
    if (mode === 'new' && lic) return { errors: [`UID ${e.Oracle_UID} already exists for this company. Use Existing or Shifting.`] };
    if ((mode === 'existing' || mode === 'shifting') && !lic) return { errors: ['Choose a UID this company already has.'] };
    if (mode === 'shifting') {
      if (!e.To_User_Name) return { errors: ['New User is required for shifting.'] };
      if (e.From_User && lower(e.From_User) === lower(e.To_User_Name)) return { errors: ['The New User is the same as the Old user.'] };
    }
    if (mode === 'new') e.Activity_Type = e.Activity_Type || 'New';
    if (mode === 'existing') e.Activity_Type = e.Activity_Type || 'Re-Installation';
    if (mode === 'shifting') e.Activity_Type = 'Shifting';
    if (mode === 'existing' || mode === 'shifting') e.Status = 'Active';
    if (mode === 'new') { e.Status = 'Active'; e.From_User = null; e.To_User_Name = null; }
      const idDate = e.FY_Date || e.Date_Opened || today();
    // Request ID is only for New entries
    if (!existing && mode === 'new') e.Request_ID = nextRequestId(ds.activity, idDate);
    if (!existing && (mode === 'existing' || mode === 'shifting')) e.Request_ID = null;
    if (!e.Work_Status && !existing) e.Work_Status = 'Pending';
    if (!lic) {
      lic = { License_No: nextLicenseNo(ds.licenses, idDate) || nextId(ds.licenses, 'License_No', 'LIC', 3), Company_ID: companyId, Oracle_UID: e.Oracle_UID, Server_ID: null, Product: null, Product_Version: null,
        DB_Type: null, DB_Version: null, WLS_Version: null, User_Type: null, Location_Site: null, Current_Holder_ID: null, Current_Status: 'Active',
        First_Installed: null, Last_Updated: null, Product_Column: null, Usage_Product: null };
      ds.licenses.push(lic);
    }
    const requester = findOrAddContact(ds, companyId, e.Contact_Person, e.Contact_Email, e.Contact_No, 'IT Support', touched);
    const newUser = findOrAddContact(ds, companyId, e.To_User_Name || e.License_User_Name, e.User_Email, e.User_Contact_No, 'P6 User', touched);

    const row = existing || { Activity_ID: Math.max(0, ...ds.activity.map((a) => Number(a.Activity_ID) || 0)) + 1 };
    const oldLicenseNo = existing ? existing.License_No : null;
    Object.assign(row, {
      Request_ID: e.Request_ID, License_No: lic.License_No, Server_ID: e.Server_ID, Company_ID: companyId, Region: e.Region, Description: e.Description,
      FY: e.FY, Month: e.Month, Activity_Type: e.Activity_Type, Requested_By_ID: requester, Contact_Person: e.Contact_Person, Contact_No: e.Contact_No,
      Contact_Email: e.Contact_Email, Product: e.Product, Product_Version: e.Product_Version, DB_Type: e.DB_Type, DB_Version: e.DB_Version,
      WLS_Version: e.WLS_Version, User_Type: e.User_Type, License_Count: e.License_Count, Date_Opened: e.Date_Opened, Date_Closed: e.Date_Closed,
      From_User: e.From_User, To_User_ID: newUser, License_User_Name: e.License_User_Name, User_Contact_No: e.User_Contact_No, User_Email: e.User_Email,
      Status: e.Status, Work_Status: e.Work_Status, Notes: e.Notes,
    });
    if (!existing) ds.activity.push(row);
    touched.activity.add(row.Activity_ID);

    if (options.closeOlder && row.Status === 'Active') {
      ds.activity.forEach((a) => {
        if (a.License_No === lic.License_No && a.Activity_ID < row.Activity_ID && a.Status === 'Active') { a.Status = 'Inactive'; touched.activity.add(a.Activity_ID); }
      });
    }
    rebuildLicense(ds, lic.License_No, touched);
    if (oldLicenseNo && oldLicenseNo !== lic.License_No) rebuildLicense(ds, oldLicenseNo, touched);
    return { entry: row, license: lic, touched: plain(touched) };
  }

  function deleteEntry(ds, activityId) {
    const row = ds.activity.find((a) => a.Activity_ID === Number(activityId));
    if (!row) return { errors: ['This entry no longer exists.'] };
    const touched = newTouched();
    const rows = ds.activity.filter((a) => a.License_No === row.License_No).sort((a, b) => a.Activity_ID - b.Activity_ID);
    const wasLatestActive = rows[rows.length - 1] === row && row.Status === 'Active';
    ds.activity.splice(ds.activity.indexOf(row), 1);
    touched.deletedActivity.add(row.Activity_ID);
    // Deleting the newest Active entry gives the license back to the entry before it
    const prev = rows[rows.length - 2];
    if (wasLatestActive && prev && prev.Status === 'Inactive') { prev.Status = 'Active'; touched.activity.add(prev.Activity_ID); }
    rebuildLicense(ds, row.License_No, touched);
    return { touched: plain(touched), companyId: row.Company_ID };
  }

  return { countedAs, ENTRY_FIELDS, CHOICES, productFromDescription, fyFromDate, monthFromDate, nextRequestId, nextLicenseNo, normWork, normDb, today, companyData, cleanEntry, saveEntry, deleteEntry };
});
