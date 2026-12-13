(() => {
  'use strict';

  const STORAGE_KEY = 'or_surgery_list_state_v1';

  const THAI_MONTHS = [
    'มกราคม', 'กุมภาพันธ์', 'มีนาคม', 'เมษายน', 'พฤษภาคม', 'มิถุนายน',
    'กรกฎาคม', 'สิงหาคม', 'กันยายน', 'ตุลาคม', 'พฤศจิกายน', 'ธันวาคม'
  ];

  const DEFAULT_RIGHTS = [
    'บัตรทอง', 'ขรก', 'ชำระเงิน', 'ประกันสังคม', 'เบิกจ่ายตรง',
    'อปท.', 'รัฐวิสาหกิจ', 'พรบ.', 'ต่างด้าว'
  ];

  const DEFAULT_WARDS = [
    'ODS', 'ศัลยกรรมชาย', 'ศัลยกรรมหญิง', 'ออร์โธปิดิกส์', 'สูติ-นรีเวช',
    'นรีเวช', 'อายุรกรรม', 'กุมารเวชกรรม', 'หู คอ จมูก', 'จักษุ',
    'ICU', 'NICU', 'ER', 'พิเศษ'
  ];

  const FIELD_OPTIONS = [
    { key: 'ignore', label: '— ไม่นำเข้า —' },
    { key: 'order', label: 'ลำดับ' },
    { key: 'hn', label: 'HN' },
    { key: 'an', label: 'AN' },
    { key: 'name', label: 'ชื่อ-นามสกุล' },
    { key: 'right', label: 'สิทธิ' },
    { key: 'age', label: 'อายุ' },
    { key: 'operation', label: 'ชื่อการผ่าตัด' },
    { key: 'ward', label: 'Ward' },
    { key: 'h', label: 'H (ผลเลือด)' },
    { key: 'b', label: 'B (ผลเลือด)' }
  ];

  // =========================================================
  // HELPERS
  // =========================================================
  function uid() {
    return 'id_' + Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
  }

  function getLocalISODate(offsetDays = 0) {
    const d = new Date();
    d.setDate(d.getDate() + offsetDays);
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  }

  function formatThaiDate(isoStr) {
    if (!isoStr || !/^\d{4}-\d{2}-\d{2}$/.test(isoStr)) return '';
    const [yStr, mStr, dStr] = isoStr.split('-');
    const y = parseInt(yStr, 10);
    const m = parseInt(mStr, 10);
    const d = parseInt(dStr, 10);
    if (!y || m < 1 || m > 12 || d < 1 || d > 31) return '';
    return `${d} ${THAI_MONTHS[m - 1]} ${y + 543}`;
  }

  function escapeHtml(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function emptyPatient() {
    return {
      id: uid(),
      order: '',
      hn: '',
      an: '',
      name: '',
      right: '',
      age: '',
      operation: '',
      ward: '',
      h: '',
      b: ''
    };
  }

  function isPatientNonEmpty(p) {
    if (!p) return false;
    return ['order', 'hn', 'an', 'name', 'right', 'age', 'operation', 'ward', 'h', 'b']
      .some((k) => String(p[k] ?? '').trim() !== '');
  }

  function countRoomCases(room) {
    return (room.patients || []).filter(isPatientNonEmpty).length;
  }

  function classifyBlood(val) {
    const s = String(val ?? '').trim().toLowerCase();
    if (!s) return '';
    if (s === 'p' || s === 'pos' || s === 'positive' || s === '+' || s === 'reactive' || s.startsWith('pos')) {
      return 'blood-positive';
    }
    if (s.includes('รอ') || s === 'pending' || s === '?') {
      return 'blood-pending';
    }
    return '';
  }

  function formatAgeForPrint(ageStr, showUnit) {
    const clean = String(ageStr ?? '').trim();
    if (!clean) return '';
    if (!showUnit) return clean;
    if (/[ก-๙a-zA-Z]/.test(clean)) return clean;
    return `${clean} ปี`;
  }

  function createDefaultState() {
    const rooms = [];
    for (let i = 1; i <= 8; i++) {
      rooms.push({
        id: uid(),
        name: `ห้องผ่าตัด ${i}`,
        patients: [emptyPatient()]
      });
    }
    return {
      version: 1,
      date: getLocalISODate(0),
      activeRoomId: rooms[0].id,
      rooms,
      settings: {
        showRight: true,
        showAgeUnit: false,
        highlightP: true,
        blankRows: 1,
        fontFamily: 'sans',
        fontSize: '14'
      },
      customRights: [],
      customWards: []
    };
  }

  // =========================================================
  // STATE & PERSISTENCE
  // =========================================================
  let state = loadState();
  let dragIndex = null;
  let activeBloodInput = null;
  let moveRowIndex = null;
  let previewScope = 'current'; // 'current' | 'all'
  let importRawRows = [];
  let importMapping = [];
  let toastTimer = null;

  function loadState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return createDefaultState();
      const parsed = JSON.parse(raw);
      if (!parsed || !Array.isArray(parsed.rooms) || parsed.rooms.length === 0) {
        return createDefaultState();
      }
      const def = createDefaultState();
      parsed.settings = Object.assign({}, def.settings, parsed.settings || {});
      parsed.customRights = Array.isArray(parsed.customRights) ? parsed.customRights : [];
      parsed.customWards = Array.isArray(parsed.customWards) ? parsed.customWards : [];
      if (!parsed.date) parsed.date = def.date;
      if (!parsed.rooms.some((r) => r.id === parsed.activeRoomId)) {
        parsed.activeRoomId = parsed.rooms[0].id;
      }
      parsed.rooms.forEach((r) => {
        if (!Array.isArray(r.patients) || r.patients.length === 0) {
          r.patients = [emptyPatient()];
        }
      });
      return parsed;
    } catch {
      return createDefaultState();
    }
  }

  function saveState(statusText = 'บันทึกอัตโนมัติแล้ว') {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
      const el = document.getElementById('saveStatus');
      if (el) {
        const now = new Date();
        const t = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
        el.textContent = `${statusText} (${t})`;
      }
    } catch (err) {
      console.error('Failed to save state:', err);
    }
  }

  function getActiveRoom() {
    let room = state.rooms.find((r) => r.id === state.activeRoomId);
    if (!room) {
      room = state.rooms[0];
      state.activeRoomId = room.id;
    }
    return room;
  }

  function showToast(msg, duration = 2600) {
    const el = document.getElementById('toast');
    if (!el) return;
    el.textContent = msg;
    el.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      el.hidden = true;
    }, duration);
  }

  function rememberCustomValues(field, val) {
    const v = String(val ?? '').trim();
    if (!v) return;
    if (field === 'right' && !DEFAULT_RIGHTS.includes(v) && !state.customRights.includes(v)) {
      state.customRights.push(v);
      renderDatalists();
    } else if (field === 'ward' && !DEFAULT_WARDS.includes(v) && !state.customWards.includes(v)) {
      state.customWards.push(v);
      renderDatalists();
    }
  }

  // =========================================================
  // RENDERING
  // =========================================================
  function renderAll() {
    renderDatalists();
    renderRoomTabs();
    renderToolbar();
    renderSheetAppearance();
    renderTable();
    updateCountsAndBadges();
  }

  function renderDatalists() {
    const rList = document.getElementById('rightsDatalist');
    const wList = document.getElementById('wardDatalist');
    const rights = [...new Set([...DEFAULT_RIGHTS, ...state.customRights])];
    const wards = [...new Set([...DEFAULT_WARDS, ...state.customWards])];
    rList.innerHTML = rights.map((v) => `<option value="${escapeHtml(v)}"></option>`).join('');
    wList.innerHTML = wards.map((v) => `<option value="${escapeHtml(v)}"></option>`).join('');
  }

  function renderRoomTabs() {
    const container = document.getElementById('roomTabs');
    container.innerHTML = '';
    state.rooms.forEach((room) => {
      const count = countRoomCases(room);
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'room-tab' +
        (room.id === state.activeRoomId ? ' active' : '') +
        (count > 0 ? ' has-cases' : '');
      btn.innerHTML = `<span>${escapeHtml(room.name)}</span><span class="room-tab-count">${count}</span>`;
      btn.addEventListener('click', () => {
        hideBloodPopover();
        state.activeRoomId = room.id;
        saveState();
        renderAll();
      });
      container.appendChild(btn);
    });
  }

  function renderToolbar() {
    const room = getActiveRoom();
    document.getElementById('roomTitleInput').value = room.name;
    document.getElementById('surgeryDateInput').value = state.date;
    const thaiDate = formatThaiDate(state.date);
    document.getElementById('thaiDatePreview').textContent = thaiDate ? `วันที่ ${thaiDate}` : '';
    document.getElementById('sheetTitleHeading').textContent = buildSheetTitle(room.name);

    document.getElementById('fontFamilySelect').value = state.settings.fontFamily;
    document.getElementById('fontSizeSelect').value = String(state.settings.fontSize);
    document.getElementById('blankRowsCount').textContent = String(state.settings.blankRows);
    document.getElementById('toggleShowRight').checked = !!state.settings.showRight;
    document.getElementById('toggleAgeUnit').checked = !!state.settings.showAgeUnit;
    document.getElementById('toggleHighlightP').checked = !!state.settings.highlightP;
  }

  function buildSheetTitle(roomName) {
    const cleanName = String(roomName ?? '').trim() || 'ห้องผ่าตัด';
    const thaiDate = formatThaiDate(state.date);
    return thaiDate ? `${cleanName} วันที่ ${thaiDate}` : cleanName;
  }

  function renderSheetAppearance() {
    const sheet = document.getElementById('editorSheet');
    sheet.classList.remove('font-sans', 'font-sarabun', 'size-12', 'size-14', 'size-16', 'size-18', 'size-20', 'hide-right', 'highlight-p');
    sheet.classList.add(`font-${state.settings.fontFamily}`);
    sheet.classList.add(`size-${state.settings.fontSize}`);
    if (!state.settings.showRight) sheet.classList.add('hide-right');
    if (state.settings.highlightP) sheet.classList.add('highlight-p');
  }

  function updateCountsAndBadges() {
    const room = getActiveRoom();
    const roomCases = countRoomCases(room);
    const nonEmptyRooms = state.rooms.filter((r) => countRoomCases(r) > 0);
    const totalCases = state.rooms.reduce((sum, r) => sum + countRoomCases(r), 0);

    document.getElementById('nonEmptyRoomBadge').textContent = String(nonEmptyRooms.length);
    document.getElementById('roomSummaryStats').textContent =
      `ห้องนี้ ${roomCases} เคส · รวมทุกห้อง ${totalCases} เคส (${nonEmptyRooms.length} ห้อง)`;

    // Update active tab count badge without full re-render
    const tabs = document.querySelectorAll('#roomTabs .room-tab');
    state.rooms.forEach((r, idx) => {
      const tab = tabs[idx];
      if (!tab) return;
      const c = countRoomCases(r);
      const countEl = tab.querySelector('.room-tab-count');
      if (countEl) countEl.textContent = String(c);
      tab.classList.toggle('has-cases', c > 0);
    });
  }

  function autoResizeTextarea(ta) {
    if (!ta) return;
    ta.style.height = 'auto';
    ta.style.height = Math.max(ta.scrollHeight, 24) + 'px';
  }

  function renderTable() {
    const room = getActiveRoom();
    const tbody = document.getElementById('surgeryTableBody');
    tbody.innerHTML = '';

    room.patients.forEach((p, idx) => {
      const tr = document.createElement('tr');
      tr.dataset.rowIndex = String(idx);
      tr.draggable = true;

      const hClass = classifyBlood(p.h);
      const bClass = classifyBlood(p.b);

      tr.innerHTML = `
        <td class="col-act">
          <div class="row-controls">
            <div class="row-controls-top">
              <span class="drag-handle" title="ลากเพื่อสลับลำดับ">⋮⋮</span>
              <button type="button" class="row-btn up" title="เลื่อนขึ้น">▲</button>
              <button type="button" class="row-btn down" title="เลื่อนลง">▼</button>
            </div>
            <div class="row-controls-top">
              <button type="button" class="row-btn move" title="ย้ายเคสไปห้องอื่น">⇄</button>
              <button type="button" class="row-btn del" title="ลบแถวนี้">✕</button>
            </div>
          </div>
        </td>
        <td class="col-order">
          <input type="text" class="cell-input center" data-field="order" value="${escapeHtml(p.order)}" aria-label="ลำดับ" />
        </td>
        <td class="col-hn">
          <input type="text" class="cell-input tabular" data-field="hn" value="${escapeHtml(p.hn)}" aria-label="HN" autocomplete="off" />
        </td>
        <td class="col-an">
          <input type="text" class="cell-input tabular" data-field="an" value="${escapeHtml(p.an)}" aria-label="AN" autocomplete="off" />
        </td>
        <td class="col-name">
          <textarea class="cell-textarea" rows="1" data-field="name" aria-label="ชื่อ-นามสกุล">${escapeHtml(p.name)}</textarea>
        </td>
        <td class="col-right">
          <input type="text" class="cell-input" data-field="right" list="rightsDatalist" value="${escapeHtml(p.right)}" aria-label="สิทธิ" />
        </td>
        <td class="col-age">
          <input type="text" class="cell-input center tabular" data-field="age" value="${escapeHtml(p.age)}" aria-label="อายุ" />
        </td>
        <td class="col-op">
          <textarea class="cell-textarea" rows="1" data-field="operation" aria-label="ชื่อการผ่าตัด">${escapeHtml(p.operation)}</textarea>
        </td>
        <td class="col-ward">
          <input type="text" class="cell-input" data-field="ward" list="wardDatalist" value="${escapeHtml(p.ward)}" aria-label="Ward" />
        </td>
        <td class="col-h ${hClass}">
          <input type="text" class="cell-input center blood-input" data-field="h" value="${escapeHtml(p.h)}" aria-label="ผลเลือด H" autocomplete="off" />
        </td>
        <td class="col-b ${bClass}">
          <input type="text" class="cell-input center blood-input" data-field="b" value="${escapeHtml(p.b)}" aria-label="ผลเลือด B" autocomplete="off" />
        </td>
      `;

      // Bind inputs
      tr.querySelectorAll('[data-field]').forEach((el) => {
        const field = el.dataset.field;
        if (el.tagName === 'TEXTAREA') {
          requestAnimationFrame(() => autoResizeTextarea(el));
        }

        el.addEventListener('input', () => {
          room.patients[idx][field] = el.value;
          if (el.tagName === 'TEXTAREA') autoResizeTextarea(el);
          if (field === 'h' || field === 'b') {
            const td = el.closest('td');
            td.classList.remove('blood-positive', 'blood-pending');
            const cls = classifyBlood(el.value);
            if (cls) td.classList.add(cls);
          }
          saveState();
          updateCountsAndBadges();
        });

        el.addEventListener('blur', () => {
          if (field === 'right' || field === 'ward') {
            rememberCustomValues(field, el.value);
            saveState();
          }
        });

        // Quick blood popover on focus/click
        if (field === 'h' || field === 'b') {
          el.addEventListener('focus', () => showBloodPopover(el));
          el.addEventListener('click', () => showBloodPopover(el));
        }

        // Keyboard navigation (Enter in single-line inputs moves down; Ctrl+Enter adds row)
        el.addEventListener('keydown', (e) => {
          if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
            e.preventDefault();
            addPatientRow(true);
            return;
          }
          if (e.key === 'Enter' && el.tagName === 'INPUT') {
            e.preventDefault();
            hideBloodPopover();
            if (idx === room.patients.length - 1) {
              addPatientRow(false, field);
            } else {
              focusCell(idx + 1, field);
            }
          } else if (e.key === 'ArrowDown' && el.tagName === 'INPUT' && !el.getAttribute('list')) {
            e.preventDefault();
            focusCell(Math.min(room.patients.length - 1, idx + 1), field);
          } else if (e.key === 'ArrowUp' && el.tagName === 'INPUT' && !el.getAttribute('list')) {
            e.preventDefault();
            focusCell(Math.max(0, idx - 1), field);
          }
        });
      });

      // Row action buttons
      tr.querySelector('.row-btn.up').addEventListener('click', () => moveRow(idx, idx - 1));
      tr.querySelector('.row-btn.down').addEventListener('click', () => moveRow(idx, idx + 1));
      tr.querySelector('.row-btn.move').addEventListener('click', () => openMoveModal(idx));
      tr.querySelector('.row-btn.del').addEventListener('click', () => deleteRow(idx));

      // Drag and Drop reordering
      tr.addEventListener('dragstart', (e) => {
        if (document.activeElement && ['INPUT', 'TEXTAREA'].includes(document.activeElement.tagName)) {
          e.preventDefault();
          return;
        }
        dragIndex = idx;
        tr.classList.add('dragging');
        e.dataTransfer.effectAllowed = 'move';
        e.dataTransfer.setData('text/plain', String(idx));
      });
      tr.addEventListener('dragend', () => {
        dragIndex = null;
        tr.classList.remove('dragging');
        tbody.querySelectorAll('tr.drag-over').forEach((r) => r.classList.remove('drag-over'));
      });
      tr.addEventListener('dragover', (e) => {
        if (dragIndex === null || dragIndex === idx) return;
        e.preventDefault();
        tbody.querySelectorAll('tr.drag-over').forEach((r) => r.classList.remove('drag-over'));
        tr.classList.add('drag-over');
      });
      tr.addEventListener('drop', (e) => {
        e.preventDefault();
        tr.classList.remove('drag-over');
        if (dragIndex !== null && dragIndex !== idx) {
          moveRow(dragIndex, idx);
        }
      });

      tbody.appendChild(tr);
    });

    // Render blank add-on preview rows at bottom (matching sample photo!)
    const blankCount = Math.max(0, Math.min(10, Number(state.settings.blankRows) || 0));
    for (let b = 0; b < blankCount; b++) {
      const btr = document.createElement('tr');
      btr.className = 'blank-preview-row';
      btr.title = 'แถวว่างสำหรับเขียนเคสแทรกด้วยมือตอนพิมพ์ (ปรับจำนวนได้ที่แถบด้านบน)';
      btr.innerHTML = `
        <td class="col-act">ว่าง</td>
        <td class="col-order"></td>
        <td class="col-hn"></td>
        <td class="col-an"></td>
        <td class="col-name"></td>
        <td class="col-right"></td>
        <td class="col-age"></td>
        <td class="col-op"></td>
        <td class="col-ward"></td>
        <td class="col-h"></td>
        <td class="col-b"></td>
      `;
      tbody.appendChild(btr);
    }
  }

  function focusCell(rowIdx, field = 'hn') {
    const el = document.querySelector(`#surgeryTableBody tr[data-row-index="${rowIdx}"] [data-field="${field}"]`);
    if (el) el.focus();
  }

  function addPatientRow(focusHn = true, focusField = 'hn') {
    const room = getActiveRoom();
    room.patients.push(emptyPatient());
    saveState();
    renderTable();
    updateCountsAndBadges();
    if (focusHn || focusField) {
      focusCell(room.patients.length - 1, focusField || 'hn');
    }
  }

  function moveRow(fromIdx, toIdx) {
    const room = getActiveRoom();
    if (toIdx < 0 || toIdx >= room.patients.length || fromIdx === toIdx) return;
    const [item] = room.patients.splice(fromIdx, 1);
    room.patients.splice(toIdx, 0, item);
    saveState();
    renderTable();
    updateCountsAndBadges();
  }

  function deleteRow(idx) {
    const room = getActiveRoom();
    const p = room.patients[idx];
    if (isPatientNonEmpty(p)) {
      const label = p.name || p.hn || `แถวที่ ${idx + 1}`;
      if (!confirm(`ต้องการลบรายชื่อ "${label}" ออกจาก${room.name} ใช่หรือไม่?`)) return;
    }
    room.patients.splice(idx, 1);
    if (room.patients.length === 0) room.patients.push(emptyPatient());
    saveState();
    renderTable();
    updateCountsAndBadges();
  }

  // =========================================================
  // BLOOD QUICK PICKER POPOVER
  // =========================================================
  function showBloodPopover(inputEl) {
    activeBloodInput = inputEl;
    const pop = document.getElementById('bloodPopover');
    const rect = inputEl.getBoundingClientRect();
    pop.hidden = false;
    const popRect = pop.getBoundingClientRect();
    let left = rect.left + rect.width / 2 - popRect.width / 2;
    left = Math.max(8, Math.min(window.innerWidth - popRect.width - 8, left));
    let top = rect.bottom + 6;
    if (top + popRect.height > window.innerHeight - 8) {
      top = rect.top - popRect.height - 6;
    }
    pop.style.left = left + 'px';
    pop.style.top = top + 'px';
  }

  function hideBloodPopover() {
    const pop = document.getElementById('bloodPopover');
    if (pop) pop.hidden = true;
    activeBloodInput = null;
  }

  // =========================================================
  // MOVE CASE TO ANOTHER ROOM
  // =========================================================
  function openMoveModal(idx) {
    if (state.rooms.length < 2) {
      showToast('มีเพียง 1 ห้อง กรุณาเพิ่มห้องผ่าตัดอื่นก่อนย้ายเคส');
      return;
    }
    const room = getActiveRoom();
    const p = room.patients[idx];
    moveRowIndex = idx;
    const info = [p.hn ? `HN: ${p.hn}` : '', p.name || '(ยังไม่ระบุชื่อ)', p.operation ? `— ${p.operation}` : '']
      .filter(Boolean).join(' ');
    document.getElementById('movePatientInfo').textContent = `ย้ายจาก ${room.name}: ${info}`;

    const sel = document.getElementById('moveTargetRoomSelect');
    sel.innerHTML = state.rooms
      .filter((r) => r.id !== room.id)
      .map((r) => `<option value="${escapeHtml(r.id)}">${escapeHtml(r.name)} (${countRoomCases(r)} เคส)</option>`)
      .join('');

    document.getElementById('moveModal').hidden = false;
  }

  function confirmMoveCase() {
    if (moveRowIndex === null) return;
    const targetId = document.getElementById('moveTargetRoomSelect').value;
    const sourceRoom = getActiveRoom();
    const targetRoom = state.rooms.find((r) => r.id === targetId);
    if (!targetRoom) return;

    const [patient] = sourceRoom.patients.splice(moveRowIndex, 1);
    if (sourceRoom.patients.length === 0) sourceRoom.patients.push(emptyPatient());

    // Remove single empty placeholder in target room before pushing
    if (targetRoom.patients.length === 1 && !isPatientNonEmpty(targetRoom.patients[0])) {
      targetRoom.patients = [patient];
    } else {
      targetRoom.patients.push(patient);
    }

    moveRowIndex = null;
    document.getElementById('moveModal').hidden = true;
    saveState();
    renderAll();
    showToast(`ย้ายเคสไปที่ ${targetRoom.name} เรียบร้อยแล้ว`);
  }

  // =========================================================
  // ROOM MANAGEMENT
  // =========================================================
  function addRoom() {
    const nextNum = state.rooms.length + 1;
    const name = prompt('ระบุชื่อห้องผ่าตัดใหม่:', `ห้องผ่าตัด ${nextNum}`);
    if (name === null) return;
    const clean = name.trim() || `ห้องผ่าตัด ${nextNum}`;
    const newRoom = { id: uid(), name: clean, patients: [emptyPatient()] };
    state.rooms.push(newRoom);
    state.activeRoomId = newRoom.id;
    saveState();
    renderAll();
    showToast(`เพิ่ม "${clean}" แล้ว`);
  }

  function renameActiveRoom() {
    const room = getActiveRoom();
    const name = prompt('เปลี่ยนชื่อห้องผ่าตัด:', room.name);
    if (name === null || !name.trim()) return;
    room.name = name.trim();
    saveState();
    renderAll();
  }

  function duplicateActiveRoom() {
    const room = getActiveRoom();
    const newName = prompt('ชื่อห้องที่คัดลอก:', `${room.name} (สำเนา)`);
    if (newName === null || !newName.trim()) return;
    const copy = {
      id: uid(),
      name: newName.trim(),
      patients: room.patients.map((p) => Object.assign({}, p, { id: uid() }))
    };
    state.rooms.push(copy);
    state.activeRoomId = copy.id;
    saveState();
    renderAll();
    showToast(`คัดลอกเป็น "${copy.name}" แล้ว`);
  }

  function deleteActiveRoom() {
    if (state.rooms.length <= 1) {
      showToast('ต้องมีห้องผ่าตัดอย่างน้อย 1 ห้อง');
      return;
    }
    const room = getActiveRoom();
    const c = countRoomCases(room);
    const msg = c > 0
      ? `ต้องการลบ "${room.name}" ซึ่งมีรายชื่อผู้ป่วย ${c} ราย ใช่หรือไม่?`
      : `ต้องการลบ "${room.name}" ใช่หรือไม่?`;
    if (!confirm(msg)) return;
    const idx = state.rooms.findIndex((r) => r.id === room.id);
    state.rooms.splice(idx, 1);
    state.activeRoomId = state.rooms[Math.max(0, idx - 1)].id;
    saveState();
    renderAll();
    showToast(`ลบ "${room.name}" แล้ว`);
  }

  // =========================================================
  // PRINT & PRINT PREVIEW RENDERER
  // =========================================================
  function buildPrintPageHtml(room) {
    const { showRight, showAgeUnit, highlightP, blankRows, fontFamily, fontSize } = state.settings;
    const classes = [
      'print-page',
      `font-${fontFamily}`,
      `size-${fontSize}`,
      showRight ? '' : 'hide-right',
      highlightP ? 'highlight-p' : ''
    ].filter(Boolean).join(' ');

    const patients = room.patients.filter(isPatientNonEmpty);
    const blanks = Math.max(0, Math.min(10, Number(blankRows) || 0));

    let rowsHtml = '';
    patients.forEach((p) => {
      const hCls = classifyBlood(p.h);
      const bCls = classifyBlood(p.b);
      const opHtml = escapeHtml(p.operation).replace(/\r?\n/g, '<br>');
      const nameHtml = escapeHtml(p.name).replace(/\r?\n/g, '<br>');
      const ageText = escapeHtml(formatAgeForPrint(p.age, showAgeUnit));
      rowsHtml += `
        <tr>
          <td class="col-order">${escapeHtml(p.order)}</td>
          <td class="col-hn">${escapeHtml(p.hn)}</td>
          <td class="col-an">${escapeHtml(p.an)}</td>
          <td class="col-name">${nameHtml}</td>
          <td class="col-right">${escapeHtml(p.right)}</td>
          <td class="col-age">${ageText}</td>
          <td class="col-op">${opHtml}</td>
          <td class="col-ward">${escapeHtml(p.ward)}</td>
          <td class="col-h ${hCls}">${escapeHtml(p.h)}</td>
          <td class="col-b ${bCls}">${escapeHtml(p.b)}</td>
        </tr>
      `;
    });

    // If room has 0 patients and 0 blank rows, still render 1 empty row so table isn't collapsed
    const effectiveBlanks = (patients.length === 0 && blanks === 0) ? 1 : blanks;
    for (let i = 0; i < effectiveBlanks; i++) {
      rowsHtml += `
        <tr class="blank-row">
          <td class="col-order"></td>
          <td class="col-hn"></td>
          <td class="col-an"></td>
          <td class="col-name"></td>
          <td class="col-right"></td>
          <td class="col-age"></td>
          <td class="col-op"></td>
          <td class="col-ward"></td>
          <td class="col-h"></td>
          <td class="col-b"></td>
        </tr>
      `;
    }

    return `
      <section class="${classes}">
        <h2 class="print-page-title">${escapeHtml(buildSheetTitle(room.name))}</h2>
        <table class="print-table">
          <colgroup>
            <col class="col-order" />
            <col class="col-hn" />
            <col class="col-an" />
            <col class="col-name" />
            <col class="col-right" />
            <col class="col-age" />
            <col class="col-op" />
            <col class="col-ward" />
            <col class="col-h" />
            <col class="col-b" />
          </colgroup>
          <thead>
            <tr>
              <th class="col-order">ลำดับ</th>
              <th class="col-hn">HN</th>
              <th class="col-an">AN</th>
              <th class="col-name">ชื่อ</th>
              <th class="col-right">สิทธิ</th>
              <th class="col-age">อายุ</th>
              <th class="col-op">ชื่อการผ่าตัด</th>
              <th class="col-ward">Ward</th>
              <th class="col-h">H</th>
              <th class="col-b">B</th>
            </tr>
          </thead>
          <tbody>${rowsHtml}</tbody>
        </table>
      </section>
    `;
  }

  function getRoomsToPrint(scope) {
    if (scope === 'all') {
      const nonEmpty = state.rooms.filter((r) => countRoomCases(r) > 0);
      return nonEmpty.length > 0 ? nonEmpty : [getActiveRoom()];
    }
    return [getActiveRoom()];
  }

  function triggerPrint(scope) {
    hideBloodPopover();
    const rooms = getRoomsToPrint(scope);
    if (scope === 'all' && state.rooms.every((r) => countRoomCases(r) === 0)) {
      showToast('ยังไม่มีรายชื่อผู้ป่วยในห้องใดเลย กำลังพิมพ์ห้องปัจจุบันแทน');
    }
    const printArea = document.getElementById('printArea');
    printArea.innerHTML = rooms.map(buildPrintPageHtml).join('');
    window.print();
  }

  function openPrintPreview(scope = 'current') {
    hideBloodPopover();
    previewScope = scope;
    renderPrintPreviewModal();
    document.getElementById('previewModal').hidden = false;
  }

  function renderPrintPreviewModal() {
    const rooms = getRoomsToPrint(previewScope);
    const body = document.getElementById('previewModalBody');
    body.innerHTML = rooms.map(buildPrintPageHtml).join('');
    const sub = document.getElementById('previewSubtitle');
    const switchBtn = document.getElementById('btnPreviewSwitchScope');
    if (previewScope === 'all') {
      sub.textContent = `กำลังแสดงทุกห้องที่มีเคส (${rooms.length} หน้า A4 แนวนอน)`;
      switchBtn.textContent = 'สลับดูเฉพาะห้องนี้';
    } else {
      sub.textContent = `กำลังแสดงเฉพาะ "${getActiveRoom().name}" (1 หน้า A4 แนวนอน)`;
      switchBtn.textContent = 'สลับดูทุกห้องที่มีเคส';
    }
  }

  // =========================================================
  // SMART IMPORT: PASTE / CSV / TSV / ZERO-DEPENDENCY XLSX
  // =========================================================
  function cleanImportedCell(val) {
    let s = String(val ?? '').trim();
    // Unwrap Excel CSV leading-zero protection formula like ="000608280"
    const m = s.match(/^="([\s\S]*)"$/);
    if (m) s = m[1];
    return s;
  }

  function parseDelimitedText(text) {
    const normalized = text.replace(/\r\n/g, '\n').replace(/\r/g, '\n').trim();
    if (!normalized) return [];

    // Detect delimiter from first non-empty lines: Tab takes priority (Excel/HIS paste)
    const sample = normalized.split('\n').slice(0, 5).join('\n');
    const tabCount = (sample.match(/\t/g) || []).length;
    const commaCount = (sample.match(/,/g) || []).length;
    const delimiter = tabCount > 0 ? '\t' : (commaCount > 0 ? ',' : '\t');

    const rows = [];
    let row = [];
    let cell = '';
    let inQuotes = false;

    for (let i = 0; i < normalized.length; i++) {
      const ch = normalized[i];
      if (inQuotes) {
        if (ch === '"') {
          if (normalized[i + 1] === '"') {
            cell += '"';
            i++;
          } else {
            inQuotes = false;
          }
        } else {
          cell += ch;
        }
      } else {
        if (ch === '"' && cell === '') {
          inQuotes = true;
        } else if (ch === delimiter) {
          row.push(cleanImportedCell(cell));
          cell = '';
        } else if (ch === '\n') {
          row.push(cleanImportedCell(cell));
          if (row.some((c) => c !== '')) rows.push(row);
          row = [];
          cell = '';
        } else {
          cell += ch;
        }
      }
    }
    row.push(cleanImportedCell(cell));
    if (row.some((c) => c !== '')) rows.push(row);
    return rows;
  }

  async function decodeTextBytesSmart(arrayBuffer) {
    const bytes = new Uint8Array(arrayBuffer);
    // Strip UTF-8 BOM if present
    let slice = bytes;
    if (bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) {
      slice = bytes.subarray(3);
      return new TextDecoder('utf-8').decode(slice);
    }
    try {
      return new TextDecoder('utf-8', { fatal: true }).decode(slice);
    } catch {
      try {
        return new TextDecoder('windows-874').decode(slice);
      } catch {
        return new TextDecoder('utf-8').decode(slice);
      }
    }
  }

  // Zero-dependency XLSX parser using built-in DecompressionStream('deflate-raw')
  async function parseXlsxArrayBuffer(arrayBuffer) {
    const bytes = new Uint8Array(arrayBuffer);
    const view = new DataView(arrayBuffer);

    // Find End of Central Directory (0x06054b50)
    let eocdOffset = -1;
    const minOff = Math.max(0, bytes.length - 65557);
    for (let i = bytes.length - 22; i >= minOff; i--) {
      if (view.getUint32(i, true) === 0x06054b50) {
        eocdOffset = i;
        break;
      }
    }
    if (eocdOffset < 0) throw new Error('ไม่พบโครงสร้างไฟล์ .xlsx ที่ถูกต้อง');

    const cdEntries = view.getUint16(eocdOffset + 10, true);
    const cdOffset = view.getUint32(eocdOffset + 16, true);

    const files = new Map();
    let ptr = cdOffset;
    const nameDecoder = new TextDecoder('utf-8');

    for (let i = 0; i < cdEntries; i++) {
      if (view.getUint32(ptr, true) !== 0x02014b50) break;
      const method = view.getUint16(ptr + 10, true);
      const compSize = view.getUint32(ptr + 20, true);
      const nameLen = view.getUint16(ptr + 28, true);
      const extraLen = view.getUint16(ptr + 30, true);
      const commentLen = view.getUint16(ptr + 32, true);
      const localHeaderOff = view.getUint32(ptr + 42, true);
      const fileName = nameDecoder.decode(bytes.subarray(ptr + 46, ptr + 46 + nameLen));
      files.set(fileName, { method, compSize, localHeaderOff });
      ptr += 46 + nameLen + extraLen + commentLen;
    }

    async function readZipEntryText(name) {
      const entry = files.get(name);
      if (!entry) return null;
      const lh = entry.localHeaderOff;
      if (view.getUint32(lh, true) !== 0x04034b50) return null;
      const lhNameLen = view.getUint16(lh + 26, true);
      const lhExtraLen = view.getUint16(lh + 28, true);
      const dataStart = lh + 30 + lhNameLen + lhExtraLen;
      const compressed = bytes.subarray(dataStart, dataStart + entry.compSize);

      if (entry.method === 0) {
        return new TextDecoder('utf-8').decode(compressed);
      }
      if (entry.method === 8) {
        if (typeof DecompressionStream === 'undefined') {
          throw new Error('เบราว์เซอร์นี้ไม่รองรับการแตกไฟล์ .xlsx โดยตรง กรุณาบันทึกเป็น CSV หรือคัดลอกวางจาก Excel');
        }
        const ds = new DecompressionStream('deflate-raw');
        const writer = ds.writable.getWriter();
        writer.write(compressed);
        writer.close();
        const outBuf = await new Response(ds.readable).arrayBuffer();
        return new TextDecoder('utf-8').decode(outBuf);
      }
      throw new Error('ไม่รองรับรูปแบบการบีบอัดในไฟล์ Excel นี้');
    }

    const xmlParser = new DOMParser();

    // Shared Strings
    const sharedStrings = [];
    const ssXml = await readZipEntryText('xl/sharedStrings.xml');
    if (ssXml) {
      const doc = xmlParser.parseFromString(ssXml, 'application/xml');
      const sis = doc.getElementsByTagName('si');
      for (let i = 0; i < sis.length; i++) {
        const ts = sis[i].getElementsByTagName('t');
        let text = '';
        for (let j = 0; j < ts.length; j++) text += ts[j].textContent || '';
        sharedStrings.push(text);
      }
    }

    // Locate first worksheet
    let sheetPath = files.has('xl/worksheets/sheet1.xml') ? 'xl/worksheets/sheet1.xml' : null;
    if (!sheetPath) {
      for (const k of files.keys()) {
        if (/^xl\/worksheets\/sheet\d+\.xml$/i.test(k)) {
          sheetPath = k;
          break;
        }
      }
    }
    if (!sheetPath) throw new Error('ไม่พบแผ่นงาน (Worksheet) ในไฟล์ .xlsx');

    const sheetXml = await readZipEntryText(sheetPath);
    const sheetDoc = xmlParser.parseFromString(sheetXml, 'application/xml');
    const rowNodes = sheetDoc.getElementsByTagName('row');

    function colRefToIndex(ref) {
      const letters = (ref || '').replace(/\d+/g, '').toUpperCase();
      let num = 0;
      for (let i = 0; i < letters.length; i++) {
        num = num * 26 + (letters.charCodeAt(i) - 64);
      }
      return Math.max(0, num - 1);
    }

    const rows = [];
    for (let r = 0; r < rowNodes.length; r++) {
      const cNodes = rowNodes[r].getElementsByTagName('c');
      const rowArr = [];
      let fallbackCol = 0;
      for (let c = 0; c < cNodes.length; c++) {
        const cellNode = cNodes[c];
        const ref = cellNode.getAttribute('r');
        const colIdx = ref ? colRefToIndex(ref) : fallbackCol;
        fallbackCol = colIdx + 1;

        const type = cellNode.getAttribute('t');
        let val = '';
        if (type === 's') {
          const vNode = cellNode.getElementsByTagName('v')[0];
          const sIdx = vNode ? parseInt(vNode.textContent, 10) : -1;
          val = sharedStrings[sIdx] ?? '';
        } else if (type === 'inlineStr') {
          const ts = cellNode.getElementsByTagName('t');
          for (let j = 0; j < ts.length; j++) val += ts[j].textContent || '';
        } else {
          const vNode = cellNode.getElementsByTagName('v')[0];
          val = vNode ? (vNode.textContent || '') : '';
        }

        while (rowArr.length < colIdx) rowArr.push('');
        rowArr[colIdx] = cleanImportedCell(val);
      }
      if (rowArr.some((x) => x !== '')) rows.push(rowArr);
    }
    return rows;
  }

  function guessColumnFieldFromHeader(text) {
    const s = String(text ?? '').trim().toLowerCase().replace(/\s+/g, '');
    if (!s) return null;
    if (/^(ลำดับ|ลำดับที่|ลำดับการผ่าตัด|ที่|no\.?|#|seq|order)$/.test(s)) return 'order';
    if (/^(hn|h\.n\.?|เลขhn|รหัสผู้ป่วย)$/.test(s)) return 'hn';
    if (/^(an|a\.n\.?|เลขan)$/.test(s)) return 'an';
    if (/^(ชื่อ|ชื่อ-สกุล|ชื่อ-นามสกุล|ชื่อสกุล|ชื่อผู้ป่วย|ผู้ป่วย|name|patient|patientname)$/.test(s)) return 'name';
    if (/^(สิทธิ|สิทธิ์|สิทธิการรักษา|pttype|right|coverage|payment)$/.test(s)) return 'right';
    if (/^(อายุ|age)$/.test(s)) return 'age';
    if (/^(ชื่อการผ่าตัด|การผ่าตัด|ผ่าตัด|หัตถการ|operation|procedure|surgery|op)$/.test(s)) return 'operation';
    if (/^(ward|หอผู้ป่วย|ตึก|แผนก|ห้องพัก)$/.test(s)) return 'ward';
    if (/^(h|hiv|anti-hiv|antihiv|ผลเลือดh)$/.test(s)) return 'h';
    if (/^(b|hbsag|hbv|hepb|ผลเลือดb)$/.test(s)) return 'b';
    return null;
  }

  function detectImportMapping(rows) {
    if (!rows.length) return { hasHeader: false, mapping: [] };
    const maxCols = Math.max(...rows.map((r) => r.length));
    const firstRow = rows[0];
    const headerGuesses = firstRow.map(guessColumnFieldFromHeader);
    const matchedCount = headerGuesses.filter(Boolean).length;

    if (matchedCount >= 2) {
      const mapping = [];
      for (let i = 0; i < maxCols; i++) {
        mapping.push(headerGuesses[i] || 'ignore');
      }
      return { hasHeader: true, mapping };
    }

    // No recognizable header row -> map by standard column layout
    let defaults;
    if (maxCols >= 10) {
      defaults = ['order', 'hn', 'an', 'name', 'right', 'age', 'operation', 'ward', 'h', 'b'];
    } else if (maxCols === 9) {
      // Check if col 4 looks like an age (number) -> 9-column without สิทธิ, else without ลำดับ
      const col4IsAge = rows.slice(0, 5).some((r) => /^\d{1,3}(\s*ปี)?$/.test(String(r[4] || '').trim()));
      const col0IsHn = rows.slice(0, 5).some((r) => /^\d{5,}$/.test(String(r[0] || '').trim()));
      if (col0IsHn) {
        defaults = ['hn', 'an', 'name', 'right', 'age', 'operation', 'ward', 'h', 'b'];
      } else if (col4IsAge) {
        defaults = ['order', 'hn', 'an', 'name', 'age', 'operation', 'ward', 'h', 'b'];
      } else {
        defaults = ['order', 'hn', 'an', 'name', 'right', 'age', 'operation', 'ward', 'h'];
      }
    } else if (maxCols === 8) {
      defaults = ['hn', 'an', 'name', 'age', 'operation', 'ward', 'h', 'b'];
    } else {
      defaults = ['hn', 'name', 'age', 'operation', 'ward', 'h', 'b'];
    }

    const mapping = [];
    for (let i = 0; i < maxCols; i++) {
      mapping.push(defaults[i] || 'ignore');
    }
    return { hasHeader: false, mapping };
  }

  function loadImportRows(rows) {
    importRawRows = rows;
    const optionsRow = document.getElementById('importOptionsRow');
    const previewWrap = document.getElementById('importPreviewWrap');
    const confirmBtn = document.getElementById('btnConfirmImport');

    if (!rows.length) {
      optionsRow.hidden = true;
      previewWrap.hidden = true;
      confirmBtn.disabled = true;
      confirmBtn.textContent = 'นำเข้าข้อมูล';
      return;
    }

    const detected = detectImportMapping(rows);
    importMapping = detected.mapping;
    document.getElementById('importHasHeader').checked = detected.hasHeader;
    optionsRow.hidden = false;
    previewWrap.hidden = false;
    renderImportPreview();
  }

  function renderImportPreview() {
    const hasHeader = document.getElementById('importHasHeader').checked;
    const table = document.getElementById('importPreviewTable');
    const maxCols = importMapping.length;
    const dataRowsCount = Math.max(0, importRawRows.length - (hasHeader ? 1 : 0));

    document.getElementById('importCountSummary').textContent = `พร้อมนำเข้า ${dataRowsCount} รายชื่อ`;
    const confirmBtn = document.getElementById('btnConfirmImport');
    confirmBtn.disabled = dataRowsCount === 0;
    confirmBtn.textContent = `นำเข้า ${dataRowsCount} รายชื่อ`;

    let thead = '<thead><tr>';
    for (let c = 0; c < maxCols; c++) {
      const opts = FIELD_OPTIONS.map(
        (o) => `<option value="${o.key}" ${importMapping[c] === o.key ? 'selected' : ''}>${escapeHtml(o.label)}</option>`
      ).join('');
      thead += `<th><select data-col-map="${c}">${opts}</select></th>`;
    }
    thead += '</tr></thead>';

    let tbody = '<tbody>';
    const previewSlice = importRawRows.slice(0, 12);
    previewSlice.forEach((r, rIdx) => {
      const isSkippedHeader = hasHeader && rIdx === 0;
      tbody += `<tr class="${isSkippedHeader ? 'header-skipped' : ''}">`;
      for (let c = 0; c < maxCols; c++) {
        tbody += `<td>${escapeHtml(r[c] ?? '')}</td>`;
      }
      tbody += '</tr>';
    });
    if (importRawRows.length > 12) {
      tbody += `<tr><td colspan="${maxCols}" style="text-align:center;color:#64748b;">... และอีก ${importRawRows.length - 12} แถว ...</td></tr>`;
    }
    tbody += '</tbody>';

    table.innerHTML = thead + tbody;
    table.querySelectorAll('select[data-col-map]').forEach((sel) => {
      sel.addEventListener('change', () => {
        const col = parseInt(sel.dataset.colMap, 10);
        importMapping[col] = sel.value;
      });
    });
  }

  function executeImport() {
    const hasHeader = document.getElementById('importHasHeader').checked;
    const mode = document.getElementById('importModeSelect').value;
    const sourceRows = hasHeader ? importRawRows.slice(1) : importRawRows;
    const imported = [];

    sourceRows.forEach((row) => {
      const p = emptyPatient();
      importMapping.forEach((field, colIdx) => {
        if (field !== 'ignore' && row[colIdx] !== undefined) {
          p[field] = String(row[colIdx]).trim();
        }
      });
      if (isPatientNonEmpty(p)) {
        rememberCustomValues('right', p.right);
        rememberCustomValues('ward', p.ward);
        imported.push(p);
      }
    });

    if (imported.length === 0) {
      showToast('ไม่พบข้อมูลผู้ป่วยที่จะนำเข้า กรุณาตรวจสอบการจับคู่คอลัมน์');
      return;
    }

    const room = getActiveRoom();
    if (mode === 'replace') {
      room.patients = imported;
    } else {
      const existing = room.patients.filter(isPatientNonEmpty);
      room.patients = existing.concat(imported);
    }

    closeImportModal();
    saveState();
    renderAll();
    showToast(`นำเข้า ${imported.length} รายชื่อเข้า "${room.name}" เรียบร้อยแล้ว`);
  }

  function openImportModal() {
    hideBloodPopover();
    document.getElementById('importModal').hidden = false;
    document.getElementById('pasteInput').focus();
  }

  function closeImportModal() {
    document.getElementById('importModal').hidden = true;
  }

  function clearImportModal() {
    document.getElementById('pasteInput').value = '';
    document.getElementById('importFileInput').value = '';
    document.getElementById('importFileName').textContent = '';
    loadImportRows([]);
  }

  // =========================================================
  // EXPORT CSV / BACKUP & RESTORE JSON / DEMO DATA
  // =========================================================
  function csvCell(val, preserveLeadingZeros = false) {
    const s = String(val ?? '');
    if (preserveLeadingZeros && /^0\d+$/.test(s)) {
      return `"=""${s.replace(/"/g, '""')}"""`;
    }
    if (/[",\r\n]/.test(s)) {
      return `"${s.replace(/"/g, '""')}"`;
    }
    return s;
  }

  function downloadFile(filename, content, mimeType) {
    const blob = new Blob([content], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function exportCsv(allRooms = false) {
    const header = allRooms
      ? ['ห้องผ่าตัด', 'ลำดับ', 'HN', 'AN', 'ชื่อ', 'สิทธิ', 'อายุ', 'ชื่อการผ่าตัด', 'Ward', 'H', 'B']
      : ['ลำดับ', 'HN', 'AN', 'ชื่อ', 'สิทธิ', 'อายุ', 'ชื่อการผ่าตัด', 'Ward', 'H', 'B'];
    const lines = [header.join(',')];
    const rooms = allRooms ? state.rooms.filter((r) => countRoomCases(r) > 0) : [getActiveRoom()];

    if (rooms.length === 0) {
      showToast('ยังไม่มีรายชื่อผู้ป่วยสำหรับส่งออก');
      return;
    }

    rooms.forEach((room) => {
      room.patients.filter(isPatientNonEmpty).forEach((p) => {
        const cols = [
          csvCell(p.order),
          csvCell(p.hn, true),
          csvCell(p.an, true),
          csvCell(p.name),
          csvCell(p.right),
          csvCell(p.age),
          csvCell(p.operation),
          csvCell(p.ward),
          csvCell(p.h),
          csvCell(p.b)
        ];
        if (allRooms) cols.unshift(csvCell(room.name));
        lines.push(cols.join(','));
      });
    });

    const dateTag = state.date || getLocalISODate(0);
    const fname = allRooms
      ? `รายชื่อผ่าตัด_ทุกห้อง_${dateTag}.csv`
      : `รายชื่อผ่าตัด_${getActiveRoom().name}_${dateTag}.csv`;
    downloadFile(fname, '\uFEFF' + lines.join('\r\n'), 'text/csv;charset=utf-8');
    showToast(`ส่งออกไฟล์ ${fname} แล้ว`);
  }

  function downloadTemplateCsv() {
    const rows = [
      ['ลำดับ', 'HN', 'AN', 'ชื่อ', 'สิทธิ', 'อายุ', 'ชื่อการผ่าตัด', 'Ward', 'H', 'B'].join(','),
      ['1', csvCell('000123456', true), '', 'นางสมหญิง ทดสอบ', 'บัตรทอง', '55', '(ODS)', '', 'N', 'N'].join(','),
      ['2', csvCell('000234567', true), csvCell('690001234', true), 'นายสมชาย ตัวอย่าง', 'ขรก', '62', 'LC (Laparoscopic Cholecystectomy)', 'ศัลยกรรมชาย', 'N', 'N'].join(',')
    ];
    downloadFile('เทมเพลต_รายชื่อผู้ป่วยผ่าตัด.csv', '\uFEFF' + rows.join('\r\n'), 'text/csv;charset=utf-8');
  }

  function backupJson() {
    const dateTag = state.date || getLocalISODate(0);
    const fname = `backup-or-surgery-list-${dateTag}.json`;
    downloadFile(fname, JSON.stringify(state, null, 2), 'application/json;charset=utf-8');
    showToast('ดาวน์โหลดไฟล์สำรองข้อมูล (.json) เรียบร้อยแล้ว');
  }

  function restoreJsonFromFile(file) {
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result));
        if (!parsed || !Array.isArray(parsed.rooms) || parsed.rooms.length === 0) {
          throw new Error('โครงสร้างไฟล์ไม่ถูกต้อง');
        }
        const def = createDefaultState();
        parsed.settings = Object.assign({}, def.settings, parsed.settings || {});
        parsed.customRights = Array.isArray(parsed.customRights) ? parsed.customRights : [];
        parsed.customWards = Array.isArray(parsed.customWards) ? parsed.customWards : [];
        if (!parsed.rooms.some((r) => r.id === parsed.activeRoomId)) {
          parsed.activeRoomId = parsed.rooms[0].id;
        }
        state = parsed;
        saveState('กู้คืนข้อมูลแล้ว');
        renderAll();
        showToast('กู้คืนข้อมูลจากไฟล์สำรองเรียบร้อยแล้ว');
      } catch (err) {
        alert('ไม่สามารถเปิดไฟล์สำรองนี้ได้: ' + err.message);
      }
    };
    reader.readAsText(file, 'utf-8');
  }

  function loadFictionalDemo() {
    const room = getActiveRoom();
    if (countRoomCases(room) > 0) {
      if (!confirm(`ต้องการแทนที่รายชื่อใน "${room.name}" ด้วยข้อมูลตัวอย่างจำลองใช่หรือไม่?`)) return;
    }
    // 100% fictional mock patients for safe testing (no real patient data)
    room.patients = [
      { id: uid(), order: '', hn: '000102938', an: '', name: 'นางสมหญิง ทดสอบระบบ', right: 'บัตรทอง', age: '55', operation: '(ODS)', ward: '', h: 'N', b: 'N' },
      { id: uid(), order: '', hn: '000204812', an: '', name: 'นางมาลี ตัวอย่างดี', right: 'บัตรทอง', age: '64', operation: '(ODS)', ward: '', h: 'N', b: 'N' },
      { id: uid(), order: '', hn: '000049182', an: '', name: 'น.ส.กานดา ใจสงบ', right: 'บัตรทอง', age: '36', operation: 'Colono c Hemorrhoidectomy (ODS)', ward: '', h: 'N', b: 'N' },
      { id: uid(), order: '', hn: '504921', an: '', name: 'MR. JOHN SAMPLE DOE', right: 'ชำระเงิน', age: '69', operation: 'ช-ย', ward: '', h: 'N', b: 'N' },
      { id: uid(), order: '', hn: '318204', an: '69001284', name: 'นายวิชัย สุขสันต์', right: 'ขรก', age: '51', operation: 'Laparoscopic Cholecystectomy', ward: 'ศัลยกรรมชาย', h: 'N', b: 'N' },
      { id: uid(), order: '', hn: '219845', an: '', name: 'นายบุญมี รักสุขภาพ', right: 'ขรก', age: '70', operation: 'ช-ย', ward: '', h: 'N', b: 'P' }
    ];
    saveState();
    renderAll();
    showToast(`โหลดข้อมูลตัวอย่างจำลองเข้า "${room.name}" แล้ว`);
  }

  // =========================================================
  // EVENT WIRING
  // =========================================================
  function bindEvents() {
    // Print buttons
    document.getElementById('btnPrintCurrent').addEventListener('click', () => triggerPrint('current'));
    document.getElementById('btnPrintAll').addEventListener('click', () => triggerPrint('all'));
    document.getElementById('btnPreviewPrint').addEventListener('click', () => openPrintPreview('current'));
    document.getElementById('btnPreviewSwitchScope').addEventListener('click', () => {
      previewScope = previewScope === 'current' ? 'all' : 'current';
      renderPrintPreviewModal();
    });
    document.getElementById('btnPrintFromPreview').addEventListener('click', () => {
      document.getElementById('previewModal').hidden = true;
      triggerPrint(previewScope);
    });

    // Room bar
    document.getElementById('btnAddRoom').addEventListener('click', addRoom);
    document.getElementById('btnRenameRoom').addEventListener('click', renameActiveRoom);
    document.getElementById('btnDuplicateRoom').addEventListener('click', duplicateActiveRoom);
    document.getElementById('btnDeleteRoom').addEventListener('click', deleteActiveRoom);

    // Room title & Date
    document.getElementById('roomTitleInput').addEventListener('input', (e) => {
      const room = getActiveRoom();
      room.name = e.target.value;
      document.getElementById('sheetTitleHeading').textContent = buildSheetTitle(room.name);
      const activeTab = document.querySelector('#roomTabs .room-tab.active span:first-child');
      if (activeTab) activeTab.textContent = room.name || 'ห้องผ่าตัด';
      saveState();
    });

    document.getElementById('surgeryDateInput').addEventListener('change', (e) => {
      state.date = e.target.value || getLocalISODate(0);
      saveState();
      renderToolbar();
    });

    document.getElementById('btnDateToday').addEventListener('click', () => {
      state.date = getLocalISODate(0);
      saveState();
      renderToolbar();
    });

    document.getElementById('btnDateTomorrow').addEventListener('click', () => {
      state.date = getLocalISODate(1);
      saveState();
      renderToolbar();
    });

    // Print customization settings
    document.getElementById('fontFamilySelect').addEventListener('change', (e) => {
      state.settings.fontFamily = e.target.value;
      saveState();
      renderSheetAppearance();
      document.querySelectorAll('.cell-textarea').forEach(autoResizeTextarea);
    });

    document.getElementById('fontSizeSelect').addEventListener('change', (e) => {
      state.settings.fontSize = e.target.value;
      saveState();
      renderSheetAppearance();
      document.querySelectorAll('.cell-textarea').forEach(autoResizeTextarea);
    });

    document.getElementById('btnBlankMinus').addEventListener('click', () => {
      state.settings.blankRows = Math.max(0, (Number(state.settings.blankRows) || 0) - 1);
      document.getElementById('blankRowsCount').textContent = String(state.settings.blankRows);
      saveState();
      renderTable();
    });

    document.getElementById('btnBlankPlus').addEventListener('click', () => {
      state.settings.blankRows = Math.min(10, (Number(state.settings.blankRows) || 0) + 1);
      document.getElementById('blankRowsCount').textContent = String(state.settings.blankRows);
      saveState();
      renderTable();
    });

    document.getElementById('toggleShowRight').addEventListener('change', (e) => {
      state.settings.showRight = e.target.checked;
      saveState();
      renderSheetAppearance();
      document.querySelectorAll('.cell-textarea').forEach(autoResizeTextarea);
    });

    document.getElementById('toggleAgeUnit').addEventListener('change', (e) => {
      state.settings.showAgeUnit = e.target.checked;
      saveState();
    });

    document.getElementById('toggleHighlightP').addEventListener('change', (e) => {
      state.settings.highlightP = e.target.checked;
      saveState();
      renderSheetAppearance();
    });

    // Quick Order buttons
    document.getElementById('btnAutoNumber').addEventListener('click', () => {
      const room = getActiveRoom();
      let n = 1;
      room.patients.forEach((p) => {
        if (isPatientNonEmpty(p)) {
          p.order = String(n++);
        }
      });
      saveState();
      renderTable();
      showToast('เติมเลขลำดับ 1, 2, 3... เรียบร้อยแล้ว');
    });

    document.getElementById('btnClearOrder').addEventListener('click', () => {
      const room = getActiveRoom();
      room.patients.forEach((p) => { p.order = ''; });
      saveState();
      renderTable();
      showToast('เว้นช่องลำดับว่างไว้เขียนด้วยมือแล้ว');
    });

    // Add row button
    document.getElementById('btnAddRow').addEventListener('click', () => addPatientRow(true));

    // Data dropdown menu
    const btnDataMenu = document.getElementById('btnDataMenu');
    const dataMenu = document.getElementById('dataMenu');
    btnDataMenu.addEventListener('click', (e) => {
      e.stopPropagation();
      const willOpen = dataMenu.hidden;
      dataMenu.hidden = !willOpen;
      btnDataMenu.setAttribute('aria-expanded', String(willOpen));
    });

    document.getElementById('btnExportCsv').addEventListener('click', () => { dataMenu.hidden = true; exportCsv(false); });
    document.getElementById('btnExportAllCsv').addEventListener('click', () => { dataMenu.hidden = true; exportCsv(true); });
    document.getElementById('btnBackupJson').addEventListener('click', () => { dataMenu.hidden = true; backupJson(); });
    document.getElementById('btnRestoreJson').addEventListener('click', () => {
      dataMenu.hidden = true;
      document.getElementById('restoreJsonInput').click();
    });
    document.getElementById('restoreJsonInput').addEventListener('change', (e) => {
      const file = e.target.files && e.target.files[0];
      if (file) restoreJsonFromFile(file);
      e.target.value = '';
    });
    document.getElementById('btnLoadDemo').addEventListener('click', () => { dataMenu.hidden = true; loadFictionalDemo(); });
    document.getElementById('btnClearRoom').addEventListener('click', () => {
      dataMenu.hidden = true;
      const room = getActiveRoom();
      if (!confirm(`ต้องการล้างรายชื่อผู้ป่วยทั้งหมดใน "${room.name}" ใช่หรือไม่?`)) return;
      room.patients = [emptyPatient()];
      saveState();
      renderAll();
      showToast(`ล้างรายชื่อใน "${room.name}" แล้ว`);
    });
    document.getElementById('btnClearAll').addEventListener('click', () => {
      dataMenu.hidden = true;
      if (!confirm('ต้องการล้างรายชื่อผู้ป่วยทั้งหมดในทุกห้องผ่าตัดใช่หรือไม่? (แนะนำให้สำรองข้อมูลก่อนหากยังต้องใช้งาน)')) return;
      state.rooms.forEach((r) => { r.patients = [emptyPatient()]; });
      saveState();
      renderAll();
      showToast('ล้างรายชื่อทั้งหมดทุกห้องแล้ว');
    });

    // Blood quick picker popover buttons
    document.getElementById('bloodPopover').addEventListener('mousedown', (e) => {
      // Prevent blur before click registers
      e.preventDefault();
    });
    document.querySelectorAll('#bloodPopover .bp-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        if (!activeBloodInput) return;
        activeBloodInput.value = btn.dataset.val;
        activeBloodInput.dispatchEvent(new Event('input', { bubbles: true }));
        hideBloodPopover();
      });
    });

    // Move modal
    document.getElementById('btnConfirmMove').addEventListener('click', confirmMoveCase);

    // Import modal
    document.getElementById('btnOpenImport').addEventListener('click', openImportModal);
    document.getElementById('btnDownloadTemplate').addEventListener('click', downloadTemplateCsv);
    document.getElementById('btnClearImport').addEventListener('click', clearImportModal);
    document.getElementById('btnConfirmImport').addEventListener('click', executeImport);
    document.getElementById('importHasHeader').addEventListener('change', renderImportPreview);

    document.querySelectorAll('.import-tab').forEach((tab) => {
      tab.addEventListener('click', () => {
        const mode = tab.dataset.importTab;
        document.querySelectorAll('.import-tab').forEach((t) => t.classList.toggle('active', t === tab));
        document.getElementById('importPanePaste').hidden = mode !== 'paste';
        document.getElementById('importPaneFile').hidden = mode !== 'file';
      });
    });

    document.getElementById('pasteInput').addEventListener('input', (e) => {
      loadImportRows(parseDelimitedText(e.target.value));
    });

    const handleImportFile = async (file) => {
      if (!file) return;
      document.getElementById('importFileName').textContent = `กำลังอ่านไฟล์: ${file.name} ...`;
      try {
        const buf = await file.arrayBuffer();
        let rows;
        if (/\.xlsx$/i.test(file.name)) {
          rows = await parseXlsxArrayBuffer(buf);
        } else {
          const text = await decodeTextBytesSmart(buf);
          rows = parseDelimitedText(text);
        }
        document.getElementById('importFileName').textContent = `ไฟล์ที่เลือก: ${file.name} (${rows.length} แถว)`;
        loadImportRows(rows);
      } catch (err) {
        document.getElementById('importFileName').textContent = '';
        alert('ไม่สามารถอ่านไฟล์นี้ได้: ' + err.message);
      }
    };

    document.getElementById('importFileInput').addEventListener('change', (e) => {
      if (e.target.files && e.target.files[0]) handleImportFile(e.target.files[0]);
    });

    const dropZone = document.getElementById('fileDropZone');
    dropZone.addEventListener('dragover', (e) => { e.preventDefault(); dropZone.classList.add('dragover'); });
    dropZone.addEventListener('dragleave', () => dropZone.classList.remove('dragover'));
    dropZone.addEventListener('drop', (e) => {
      e.preventDefault();
      dropZone.classList.remove('dragover');
      if (e.dataTransfer.files && e.dataTransfer.files[0]) handleImportFile(e.dataTransfer.files[0]);
    });

    // Generic modal close buttons & backdrop click
    document.querySelectorAll('[data-close-modal]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.dataset.closeModal;
        const m = document.getElementById(id);
        if (m) m.hidden = true;
      });
    });

    document.querySelectorAll('.modal-backdrop').forEach((backdrop) => {
      backdrop.addEventListener('click', (e) => {
        if (e.target === backdrop) backdrop.hidden = true;
      });
    });

    // Close popovers/menus on outside click or Escape
    document.addEventListener('click', (e) => {
      if (!dataMenu.hidden && !btnDataMenu.contains(e.target) && !dataMenu.contains(e.target)) {
        dataMenu.hidden = true;
        btnDataMenu.setAttribute('aria-expanded', 'false');
      }
      const pop = document.getElementById('bloodPopover');
      if (!pop.hidden && !pop.contains(e.target) && e.target !== activeBloodInput) {
        hideBloodPopover();
      }
    });

    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        hideBloodPopover();
        dataMenu.hidden = true;
        document.querySelectorAll('.modal-backdrop').forEach((m) => { m.hidden = true; });
      }
    });

    // Sync printArea if user presses Ctrl+P directly in browser!
    window.addEventListener('beforeprint', () => {
      const printArea = document.getElementById('printArea');
      if (!printArea.innerHTML.trim()) {
        printArea.innerHTML = buildPrintPageHtml(getActiveRoom());
      }
    });
    window.addEventListener('afterprint', () => {
      // Clear so next Ctrl+P always refreshes latest current room
      document.getElementById('printArea').innerHTML = '';
    });

    // Recompute textarea heights on window resize
    window.addEventListener('resize', () => {
      hideBloodPopover();
      document.querySelectorAll('.cell-textarea').forEach(autoResizeTextarea);
    });
  }

  // Register PWA Service Worker
  if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('./sw.js').catch(() => {});
    });
  }

  // Boot
  bindEvents();
  renderAll();
})();
