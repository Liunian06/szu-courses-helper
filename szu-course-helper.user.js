// ==UserScript==
// @name         SZU选课助手
// @author       Liunian06
// @namespace    local.szu.course-helper
// @homepageURL  https://github.com/Liunian06/szu-courses-helper
// @version      1.0.5
// @license      MIT
// @description  帮助SZUer的一个选课脚本，展示不同课程所需学分
// @match        https://ehall.szu.edu.cn/jwapp/sys/xywccx/*default/index.do*
// @match        *://bkxk.szu.edu.cn/xsxkapp/*default/grablessons.do*
// @match        *://bkxk.szu.edu.cn/xsxkapp/*default/curriculavariable.do*
// @match        *://ehall.szu.edu.cn/jwapp/sys/xsxkapp/*default/grablessons.do*
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM_xmlhttpRequest
// @connect      ehall.szu.edu.cn
// @run-at       document-start
// @inject-into  content
// ==/UserScript==

(function () {
  'use strict';

  var state = { lastResult: null, courses: [], capturedResponses: 0, selectionRefresh: null, selectedCourses: [], selectedLoaded: false, selectedApiCourses: [], selectedApiLoaded: false, selectedApiStatus: 'idle', selectedApiError: null };
  var selectionFetchState = { status: 'idle', detail: null };
  var selectionUiState = { minimized: false, theme: 'system', loaded: false };
  var SELECTION_UI_KEY = 'szu-course-helper:selection-ui:v1';
  var ACADEMIC_ACTIONS = ['grpyfacx', 'cxscfa', 'cxscfakz', 'cxscfakzkc', 'pyfakzkccx', 'xscjcxtjgl', 'dqxnxq', 'cxxsxkjg'];
  var ACADEMIC_BASE_URL = 'https://ehall.szu.edu.cn/jwapp/sys/xywccx/modules/xywccx/';
  var fieldDescriptions = {
    schemaVersion: '导出数据结构版本。',
    collectedAt: '采集时间，ISO 8601格式。',
    source: '来源页面路径，不包含登录凭证或临时参数。',
    student: '页面显示的学生身份信息。',
    plan: '当前培养方案名称。',
    total: '培养方案总体学分汇总。',
    categories: '培养方案模块级汇总。',
    courses: '课程级明细列表，优先来自页面接口响应，DOM表格为兜底来源。',
    courseSummary: '逐课完成状态汇总。',
    'courses[].courseCode': '课程号，通常是具体开课课程编号。',
    'courses[].courseGroupCode': '课程总号，用于识别同一课程的课程实例或总课程；接口未返回时为null，不使用内部课组ID替代。',
    'courses[].outsidePlan': '课程未匹配到培养方案课组时为true，自动归入其他扩展通识课程。',
    'courses[].courseName': '课程名称。',
    'courses[].credits': '课程学分。',
    'courses[].courseNature': '课程性质，优先读取KCXZDM_DISPLAY。',
    'courses[].courseCategory': '课程类别，优先读取KCLBDM_DISPLAY，缺失时使用培养方案课组路径。',
    'courses[].creditType': '学分类型，优先读取XFLBDM_DISPLAY（如理科学分），其次读取XFLXDM_DISPLAY等字段；接口未返回时为null。',
    'courses[].completionStatus': '统一完成状态：已完成、未完成、未修读或待确认。',
    'courses[].passed': '是否通过；true、false或null。',
    'courses[].status': '学校接口原始完成状态，主要依据SFTG和TDKC。',
    'courses[].semester': '实际修读学年学期，接口未提供时为null。',
    'courses[].score': '成绩显示值，接口未提供时为null。',
    'courses[].source': '合并的数据来源，包括学业完成、培养方案和学生成绩接口。',
    'courses[].raw': '课程对象中未标准化的原始字段，便于复核。',
    selectedCourses: '当前选课页面已选课程列表，仅用于展示本次选课状态，不计入历史已完成学分。',
    selectedLoaded: '是否已经从已选课程面板或courseResult.do接口读取到当前已选课程。',
    'sectionGaps[].selectedCount': '当前已选课程数量；仅在该板块按课程门数统计时展示为已选门数。',
    'sectionGaps[].selectedCredits': '当前已选课程学分；仅在该板块按学分统计时展示为已选分数。',
    'total.actualCredits': '培养方案接口SJWCXF字段，实际修读学分。',
    'total.effectiveCredits': '培养方案接口WCXF字段，有效学分。',
    'total.outsidePlanCredits': '培养方案外课程累计可用学分，来自培养方案接口FAWXF。',
    'sectionGaps[].availableCredits': '该板块可用于完成要求的累计学分；其他扩展通识课程取total.outsidePlanCredits，普通选修课取课组已修学分。',
    'sectionGaps[].completed': '按板块规则计入完成量；其他扩展通识课程保留实际培养方案外学分，缺口按要求学分与实际学分的差值计算。',
    'total.schoolEffectiveCredits': '学校接口原始有效学分，等同于total.effectiveCredits。',
    'total.schoolMissingCredits': '学校接口原始缺总学分，等同于total.missingCredits。',
    'total.outsidePlanCreditsApplied': '按其他扩展通识课程要求最多计入总账的培养方案外学分。',
    'total.ruleAdjustedEffectiveCredits': '按本工具确认规则调整后的有效学分，包含其他扩展通识课程可计入的培养方案外学分。',
    'total.ruleAdjustedMissingCredits': '按本工具确认规则调整后的总缺口学分。',
    rawText: '页面可见原始文本快照。',
    capture: '网络捕获摘要，不保存带临时凭证的完整请求URL或响应正文。',
    sectionGaps: '按培养方案课组计算的板块缺口；必修课按逐门完成，选修课按累计学分达到要求，其他扩展通识课程按培养方案外学分判断。',
    'sectionGaps[].metric': 'credit表示选修或培养方案外学分口径，course_count表示必修课程门数口径。',
    'sectionGaps[].completionRule': 'required_each_course表示必修逐门完成，elective_credit_threshold表示选修达到学分阈值，outside_plan_credit_threshold表示培养方案外学分达到阈值。',
    'sectionGaps[].ruleSatisfied': '按本工具规则计算该板块是否完成；missing为0时为true。',
    'sectionGaps[].computedStatus': '按本工具规则计算的完成状态，与学校接口原始groupStatus分开保留。',
    'sectionGaps[].missingCourses': '仅必修门数型课组列出未通过或未修读课程；选修课组不将候选课程误列为确定缺课。',
    'sectionGaps[].candidateCourses': '仅选修学分型课组在存在学分缺口时列出可用于补足的课程候选，不等同于必须全部修读。',
    'sectionGaps[].childSections': '父板块的直接子分类，每个子分类独立保留要求、已修、缺口和候选课程。',
    'sectionGaps[].candidateCoursesByCategory': '按直接子分类名称拆分的候选课程，避免把不同选修类别混成一个课程池。',
    'sectionGaps[].excludedFromCandidateAnalysis': '其他扩展通识课程为true时，不生成后选课程候选，仅按培养方案外学分判断。',
    'sectionGaps[].evidence': '缺口计算使用cxscfakz的YQXF/WCXF或YQMS/WCMS、cxscfakzkc的SFTG，以及其他扩展通识课程的total.FAWXF。',
  };

  function cleanUrl(value) {
    try {
      var url = new URL(String(value), location.href);
      return url.origin + url.pathname;
    } catch (error) {
      return String(value || '').split('?')[0].split('#')[0];
    }
  }

  function parseResponseBody(body) {
    var responseText = String(body == null ? '' : body).replace(/^\uFEFF/, '').trim();
    if (!responseText) return null;
    try { return JSON.parse(responseText); } catch (error) {
      var jsonp = responseText.match(/^[\w$.[\]-]+\s*\(([\s\S]*)\)\s*;?$/);
      if (!jsonp) return null;
      try { return JSON.parse(jsonp[1]); } catch (parseError) { return null; }
    }
  }
  function recordCapturedResponse(url, body, source, status, action) {
    var parsed = parseResponseBody(body);
    if (!parsed) return null;
    window.__SZU_COURSE_CAPTURE__ = window.__SZU_COURSE_CAPTURE__ || [];
    window.__SZU_COURSE_CAPTURE__.push({
      url: cleanUrl(url),
      action: action || null,
      source: source || 'gm_xhr',
      status: status || 0,
      data: parsed
    });
    return parsed;
  }
  function formEncode(params) {
    return Object.keys(params || {}).filter(function (key) {
      return params[key] != null;
    }).map(function (key) {
      return encodeURIComponent(key) + '=' + encodeURIComponent(String(params[key]));
    }).join('&');
  }
  function gmRequestAction(action, params) {
    if (typeof GM_xmlhttpRequest !== 'function') {
      return Promise.reject(new Error('Tampermonkey未提供GM_xmlhttpRequest，请确认脚本权限已生效'));
    }
    var url = ACADEMIC_BASE_URL + action + '.do';
    return new Promise(function (resolve, reject) {
      GM_xmlhttpRequest({
        method: 'POST',
        url: url,
        data: formEncode(params),
        headers: {
          'Accept': 'application/json, text/javascript, */*; q=0.01',
          'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
          'X-Requested-With': 'XMLHttpRequest'
        },
        anonymous: false,
        timeout: 20000,
        onload: function (response) {
          var parsed = recordCapturedResponse(url, response.responseText, 'gm_xhr', response.status, action);
          if (response.status < 200 || response.status >= 400) {
            reject(new Error(action + ': HTTP ' + response.status));
          } else if (!parsed) {
            reject(new Error(action + ': 返回内容不是JSON，可能未登录或跨域权限未允许'));
          } else {
            resolve(parsed);
          }
        },
        onerror: function () { reject(new Error(action + ': 跨域请求失败')); },
        ontimeout: function () { reject(new Error(action + ': 请求超时')); },
        onabort: function () { reject(new Error(action + ': 请求被取消')); }
      });
    });
  }
  function selectionStudentInfo() {
    try {
      var value = sessionStorage.getItem('studentInfo');
      var info = value ? JSON.parse(value) : null;
      if (!info) return null;
      return {
        raw: info,
        studentId: normalize(info.code || info.studentCode || info.xh || info.XH) || null
      };
    } catch (error) {
      return null;
    }
  }
  function clearAcademicCaptures() {
    var captures = window.__SZU_COURSE_CAPTURE__ || [];
    window.__SZU_COURSE_CAPTURE__ = captures.filter(function (item) {
      if (!item) return false;
      if (ACADEMIC_ACTIONS.indexOf(item.action) >= 0) return false;
      var datas = item.data && item.data.datas;
      if (datas && ACADEMIC_ACTIONS.some(function (action) { return Object.prototype.hasOwnProperty.call(datas, action); })) return false;
      var url = String(item.url || '');
      if (/\/jwapp\/sys\/xywccx\/modules\/xywccx\//.test(url)) return false;
      return true;
    });
  }
  function installNetworkCapture() {
    if (window.__SZU_COURSE_CAPTURE_INSTALLED__) return;
    window.__SZU_COURSE_CAPTURE_INSTALLED__ = true;
    window.__SZU_COURSE_CAPTURE__ = window.__SZU_COURSE_CAPTURE__ || [];
    function save(url, body, source, status, action) {
      if (!body || body.length > 8000000) return;
      var parsed = null;
      var responseText = String(body).replace(/^\uFEFF/, '').trim();
      try { parsed = JSON.parse(responseText); } catch (error) {
        var jsonp = responseText.match(/^[\w$.[\]-]+\s*\(([\s\S]*)\)\s*;?$/);
        if (!jsonp) return;
        try { parsed = JSON.parse(jsonp[1]); } catch (parseError) { return; }
      }
      var safeUrl = '';
      try { var parsedUrl = new URL(String(url), location.href); safeUrl = parsedUrl.origin + parsedUrl.pathname; } catch (error) { safeUrl = String(url || '').split('?')[0].split('#')[0]; }
      var item = { url: safeUrl, action: action || null, source: source, status: status || 0, data: parsed };
      window.postMessage({ source: 'szu-course-helper', payload: item }, '*');
      return parsed;
    }
    var originalFetch = window.fetch;
    if (originalFetch) {
      window.fetch = function () {
        var args = arguments;
        return originalFetch.apply(this, args).then(function (response) {
          try {
            var clone = response.clone();
            clone.text().then(function (body) { save(args[0] && args[0].url ? args[0].url : args[0], body, 'fetch', response.status, null); }).catch(function () {});
          } catch (error) {}
          return response;
        });
      };
    }
    var OriginalXHR = window.XMLHttpRequest;
    if (OriginalXHR) {
      var open = OriginalXHR.prototype.open;
      var send = OriginalXHR.prototype.send;
      OriginalXHR.prototype.open = function (method, url) {
        this.__szuUrl = url;
        return open.apply(this, arguments);
      };
      OriginalXHR.prototype.send = function () {
        this.addEventListener('load', function () {
          try {
            var body = this.responseType === 'json' ? JSON.stringify(this.response) : this.responseText;
            save(this.__szuUrl, body, 'xhr', this.status, null);
          } catch (error) {}
        });
        return send.apply(this, arguments);
      };
    }
    function postStatus(status, detail) {
      window.postMessage({ source: 'szu-course-helper-status', status: status, detail: detail || null }, '*');
    }
    function requestAction(action, params) {
      if (!originalFetch) return Promise.reject(new Error('fetch不可用'));
      var body = new URLSearchParams();
      Object.keys(params || {}).forEach(function (key) {
        if (params[key] != null) body.append(key, String(params[key]));
      });
      var url = location.origin + '/jwapp/sys/xywccx/modules/xywccx/' + action + '.do';
      return originalFetch.call(window, url, {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Accept': 'application/json, text/javascript, */*; q=0.01',
          'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
          'X-Requested-With': 'XMLHttpRequest'
        },
        body: body.toString()
      }).then(function (response) {
        return response.text().then(function (text) {
          var parsed = save(url, text, 'targeted', response.status, action);
          if (!response.ok) throw new Error(action + ': HTTP ' + response.status);
          if (!parsed) throw new Error(action + ': 返回内容不是JSON，登录状态可能已失效');
          return action;
        });
      });
    }
    window.addEventListener('message', function (event) {
      if (event.source !== window || !event.data || event.data.source !== 'szu-course-helper-control' || event.data.command !== 'collect-exact') return;
      var studentId = window.userId || window.CURRENT_PYFACX_USERID || null;
      var planIds = [];
      if (window.CURRENT_PYFACX_PYFADM) planIds.push(window.CURRENT_PYFACX_PYFADM);
      Array.prototype.forEach.call(document.querySelectorAll('[data-action="查看详情"][pyfadm], .grpyfa-content[pyfadm]'), function (node) {
        var value = node.getAttribute('pyfadm');
        if (value && planIds.indexOf(value) < 0) planIds.push(value);
      });
      if (!studentId || !planIds.length) {
        postStatus('error', { message: '未读取到当前学号或培养方案代码', studentIdFound: !!studentId, planCount: planIds.length });
        return;
      }
      postStatus('collecting', { studentId: studentId, planCount: planIds.length });
      var jobs = [];
      planIds.forEach(function (planId) {
        var common = { XH: studentId, PYFADM: planId, BYNJDM: '-', SCLBDM: '04', pageSize: '1000', pageNumber: '1' };
        jobs.push(requestAction('cxscfa', common).catch(function (error) { return error.message; }));
        jobs.push(requestAction('cxscfakz', common).catch(function (error) { return error.message; }));
        jobs.push(requestAction('cxscfakzkc', Object.assign({}, common, { '*order': '+SFTG' })).catch(function (error) { return error.message; }));
        jobs.push(requestAction('pyfakzkccx', { PYFADM: planId, pageSize: '1000', pageNumber: '1' }).catch(function (error) { return error.message; }));
      });
      jobs.push(requestAction('xscjcxtjgl', { XH: studentId, '*order': '+XNXQDM', pageSize: '1000', pageNumber: '1' }).catch(function (error) { return error.message; }));
      jobs.push(requestAction('dqxnxq', {}).catch(function (error) { return error.message; }));
      jobs.push(requestAction('cxxsxkjg', { XH: studentId, pageSize: '1000', pageNumber: '1' }).catch(function (error) { return error.message; }));
      Promise.all(jobs).then(function (results) {
        postStatus('complete', { requestCount: jobs.length, results: results });
      });
    });
  }

  function injectMainWorldCapture() {
    try {
      var code = '(' + installNetworkCapture.toString() + ')();';
      var node = document.createElement('script');
      node.textContent = code;
      (document.documentElement || document.head).appendChild(node);
      node.remove();
    } catch (error) {
      installNetworkCapture();
    }
  }
  window.addEventListener('message', function (event) {
    if (event.source !== window || !event.data) return;
    if (event.data.source === 'szu-course-helper' && event.data.payload) {
      window.__SZU_COURSE_CAPTURE__ = window.__SZU_COURSE_CAPTURE__ || [];
      window.__SZU_COURSE_CAPTURE__.push(event.data.payload);
      if (/\/courseResult\.do(?:$|[?])|\/selectedcourse\.do(?:$|[?])/.test(String(event.data.payload.url || '')) && typeof state.selectionRefresh === 'function') {
        setTimeout(state.selectionRefresh, 0);
      }
    }
    if (event.data.source === 'szu-course-helper-status') {
      state.targetedStatus = event.data.status;
      state.targetedDetail = event.data.detail || null;
    }
  });
  injectMainWorldCapture();

  function pageText() { return document.body && document.body.innerText ? document.body.innerText : ''; }
  function normalize(value) { return String(value == null ? '' : value).replace(/\s+/g, ' ').trim(); }
  function numberValue(value) {
    if (value == null || value === '') return null;
    var match = String(value).replace(/,/g, '').match(/-?\d+(?:\.\d+)?/);
    return match ? Number(match[0]) : null;
  }
  function roundCredits(value) {
    if (value == null || !isFinite(value)) return null;
    return Math.round(Number(value) * 100) / 100;
  }
  function parsePair(line, label) {
    var match = line.match(new RegExp(label + '\\s*([0-9.]+)'));
    return match ? numberValue(match[1]) : null;
  }
  function classifyLine(line) {
    var category = line.indexOf('要求门数') >= 0 ? 'course_count' : line.indexOf('要求学分') >= 0 ? 'credit' : 'summary';
    return {
      name: line.replace(/要求.*$/, '').trim(),
      category: category,
      required: parsePair(line, '要求(?:学分|门数)'),
      completed: parsePair(line, '(?:实际修读|已修学分|已修门数|有效学分)'),
      missing: parsePair(line, '缺(?:总学分|学分|门)'),
      raw: line
    };
  }

  var aliases = {
    courseCode: [/^YKCH$/i, /^KCH$/i, /课程号/i, /课程编号/i, /course.?code/i, /course.?no/i, /kcdm/i],
    courseGroupCode: [/^TYKCBS$/i, /^KCHZ$/i, /课程总号/i, /课程组号/i, /course.?group/i, /course.?total/i],
    courseName: [/^KCM$/i, /^KCMC$/i, /课程名称/i, /^课程名$/i, /course.?name/i],
    credits: [/^XF$/i, /^QDXF$/i, /^学分$/i, /学分数/i, /credit(?!type)/i],
    courseNature: [/^KCXZDM_DISPLAY$/i, /^KCXZ_DISPLAY$/i, /^KCXZ$/i, /课程性质/i, /course.?nature/i, /course.?attribute/i, /性质/i],
    courseCategory: [/^KCLBDM_DISPLAY$/i, /^KCLB_DISPLAY$/i, /^KCLB$/i, /^KZM$/i, /课程类别/i, /课程分类/i, /所属类别/i, /course.?categor/i],
    creditType: [/^XFLBDM_DISPLAY$/i, /^XFLBDM$/i, /^XFLXDM_DISPLAY$/i, /^XFLX_DISPLAY$/i, /^XFLXDM$/i, /^XFLX$/i, /学分类型/i, /学分类别/i, /credit.?type/i, /xf.?lx/i],
    status: [/^SFTG$/i, /^TDKC$/i, /完成状态/i, /修读状态/i, /成绩状态/i, /课程状态/i, /status/i, /state/i]
  };
  function getField(record, field) {
    var keys = Object.keys(record || {});
    for (var i = 0; i < keys.length; i += 1) {
      var key = String(keys[i]).replace(/[ _-]/g, '');
      if (aliases[field].some(function (pattern) { return pattern.test(keys[i]) || pattern.test(key); })) return record[keys[i]];
    }
    return null;
  }
  function looksLikeCourse(record) {
    if (!record || Array.isArray(record) || typeof record !== 'object') return false;
    var hasName = getField(record, 'courseName') != null;
    var hasCode = getField(record, 'courseCode') != null || getField(record, 'courseGroupCode') != null;
    var hasCredit = getField(record, 'credits') != null;
    return (hasName && hasCode) || (hasName && hasCredit);
  }
  function completionFromRecord(record) {
    var passed = record && record.SFTG != null ? String(record.SFTG) : null;
    var substituted = normalize(record && record.TDKC);
    if (passed === '1' || substituted === '已修读') return { completionStatus: '已完成', passed: true };
    if (passed === '0') return { completionStatus: '未完成', passed: false };
    if (passed === '2') return { completionStatus: '未修读', passed: false };
    if (numberValue(record && record.QDXF) > 0) return { completionStatus: '已完成', passed: true };
    return { completionStatus: '待确认', passed: null };
  }
  function standardize(record, source, sourceUrl) {
    var completion = completionFromRecord(record || {});
    return {
      courseCode: normalize(getField(record, 'courseCode')) || null,
      courseGroupCode: normalize(getField(record, 'courseGroupCode')) || null,
      courseName: normalize(getField(record, 'courseName')) || null,
      credits: numberValue(getField(record, 'credits')),
      courseNature: normalize(getField(record, 'courseNature')) || null,
      courseCategory: normalize(getField(record, 'courseCategory')) || null,
      creditType: normalize(getField(record, 'creditType')) || null,
      completionStatus: completion.completionStatus,
      passed: completion.passed,
      status: normalize(record && record.SFTG) || normalize(record && record.TDKC) || normalize(getField(record, 'status')) || null,
      semester: normalize(record && (record.XNXQDM_DISPLAY || record.XNXQDM)) || null,
      score: normalize(record && (record.DJCJMC || record.ZCJ)) || null,
      source: source,
      sourceUrl: sourceUrl || null,
      raw: record
    };
  }
  function parseNested(value) {
    if (typeof value !== 'string') return value;
    var candidate = value.trim();
    if (!candidate || (candidate[0] !== '{' && candidate[0] !== '[')) return value;
    try { return JSON.parse(candidate); } catch (error) { return value; }
  }
  function rowsToObjects(value) {
    if (!Array.isArray(value) || value.length < 2 || !Array.isArray(value[0])) return null;
    var headers = value[0].map(function (header) { return normalize(header); });
    if (!headers.some(function (header) { return /课程号|课程总号|课程名称|学分|kch|kcmc|xf/i.test(header); })) return null;
    return value.slice(1).map(function (row) {
      var record = {};
      headers.forEach(function (header, index) { if (header) record[header] = row[index] == null ? null : row[index]; });
      return record;
    });
  }
  function walk(value, source, sourceUrl, output, seen) {
    value = parseNested(value);
    if (!value || typeof value !== 'object') return;
    if (seen.indexOf(value) >= 0) return;
    seen.push(value);
    if (Array.isArray(value)) {
      var inferredRows = rowsToObjects(value);
      (inferredRows || value).forEach(function (item) { walk(item, source, sourceUrl, output, seen); });
      return;
    }
    if (looksLikeCourse(value)) output.push(standardize(value, source, sourceUrl));
    Object.keys(value).forEach(function (key) { walk(value[key], source, sourceUrl, output, seen); });
  }
  function dedupe(courses) {
    var map = {};
    courses.forEach(function (course) {
      var key = [course.courseCode, course.courseGroupCode, course.courseName, course.credits].join('|');
      if (!key.replace(/\|/g, '')) return;
      if (!map[key]) map[key] = course;
      else if (map[key].source === 'dom' && course.source === 'network') map[key] = course;
    });
    return Object.keys(map).map(function (key) { return map[key]; });
  }
  function markOutsidePlanCourses(courses) {
    var outsidePlanPath = '通识模块 / 扩展通识选修课 / 其他扩展通识课程';
    return (courses || []).map(function (course) {
      if (normalize(course.courseGroupName)) {
        return Object.assign({}, course, { outsidePlan: false });
      }
      return Object.assign({}, course, {
        courseGroupName: outsidePlanPath,
        outsidePlan: true
      });
    });
  }
  function getActionRows(action) {
    var rows = [];
    (window.__SZU_COURSE_CAPTURE__ || []).forEach(function (item) {
      var data = item && item.data;
      var dataset = data && data.datas && data.datas[action];
      if (dataset && Array.isArray(dataset.rows)) rows = rows.concat(dataset.rows);
      else if (item && item.action === action && data && Array.isArray(data.rows)) rows = rows.concat(data.rows);
    });
    return rows;
  }
  function uniqueRows(rows, key) {
    var map = {};
    (rows || []).forEach(function (row) {
      var value = row && row[key];
      var id = value == null || value === '' ? JSON.stringify(row) : String(value);
      if (!map[id]) map[id] = row;
    });
    return Object.keys(map).map(function (id) { return map[id]; });
  }
  function firstValue(records, keys) {
    for (var i = 0; i < records.length; i += 1) {
      var record = records[i] || {};
      for (var j = 0; j < keys.length; j += 1) {
        var value = record[keys[j]];
        if (value != null && normalize(value) !== '') return value;
      }
    }
    return null;
  }
  function equalValue(left, right) {
    return normalize(left).toLowerCase() !== '' && normalize(left).toLowerCase() === normalize(right).toLowerCase();
  }
  function sameCourse(left, right) {
    if (!left || !right) return false;
    var leftCodes = [left.YKCH, left.KCH];
    var rightCodes = [right.YKCH, right.KCH];
    for (var i = 0; i < leftCodes.length; i += 1) {
      for (var j = 0; j < rightCodes.length; j += 1) {
        if (equalValue(leftCodes[i], rightCodes[j])) return true;
      }
    }
    if (equalValue(left.TYKCBS, right.TYKCBS)) return true;
    return equalValue(left.KCM, right.KCM);
  }
  function findMatchingRow(rows, target) {
    for (var i = 0; i < rows.length; i += 1) {
      if (sameCourse(rows[i], target)) return rows[i];
    }
    return null;
  }
  function findGroup(groups, groupId) {
    for (var i = 0; i < groups.length; i += 1) {
      if (equalValue(groups[i].KZH, groupId)) return groups[i];
    }
    return null;
  }
  function groupPath(group, groups) {
    if (!group) return null;
    var names = [];
    var current = group;
    var guard = 0;
    while (current && guard < 20) {
      if (normalize(current.KZM)) names.unshift(normalize(current.KZM));
      if (!current.FKZH || String(current.FKZH) === '-1') break;
      current = findGroup(groups, current.FKZH);
      guard += 1;
    }
    return names.length ? names.join(' / ') : null;
  }
  function mergeExactCourse(progress, definition, score, group, groups) {
    var records = [progress, definition, score, group];
    var completion = completionFromRecord(progress || score || {});
    var rawStatus = firstValue(records, ['SFTG_DISPLAY', 'SFTG', 'TDKC']);
    return {
      courseCode: normalize(firstValue(records, ['YKCH', 'KCH'])) || null,
      courseGroupCode: normalize(firstValue(records, ['TYKCBS', 'KCHZ'])) || null,
      courseName: normalize(firstValue(records, ['KCM', 'KCMC'])) || null,
      credits: numberValue(firstValue(records, ['XF', 'QDXF'])),
      courseNature: normalize(firstValue(records, ['KCXZDM_DISPLAY', 'KCXZ_DISPLAY', 'KCXZ'])) || null,
      courseCategory: normalize(firstValue(records, ['KCLBDM_DISPLAY', 'KCLB_DISPLAY', 'KCLB'])) || groupPath(group, groups),
      creditType: normalize(firstValue(records, ['XFLBDM_DISPLAY', 'XFLBDM', 'XFLXDM_DISPLAY', 'XFLX_DISPLAY', 'XFLXDM', 'XFLX'])) || null,
      completionStatus: completion.completionStatus,
      passed: completion.passed,
      status: normalize(rawStatus) || null,
      semester: normalize(firstValue(records, ['XNXQDM_DISPLAY', 'XNXQDM', 'XDXNXQ', 'XDXQ'])) || null,
      score: normalize(firstValue(records, ['DJCJMC', 'ZCJ'])) || null,
      earnedCredits: numberValue(firstValue([score, progress], ['QDXF'])),
      planId: normalize(firstValue(records, ['PYFADM'])) || null,
      courseGroupId: normalize(firstValue(records, ['KZH'])) || null,
      courseGroupName: groupPath(group, groups),
      source: ['cxscfakzkc', definition ? 'pyfakzkccx' : null, score ? 'xscjcxtjgl' : null, group ? 'cxscfakz' : null].filter(Boolean),
      completionEvidence: {
        SFTG: progress && progress.SFTG != null ? progress.SFTG : null,
        TDKC: progress && progress.TDKC != null ? progress.TDKC : null,
        QDXF: score && score.QDXF != null ? score.QDXF : null
      },
      raw: { progress: progress || null, definition: definition || null, score: score || null, group: group || null }
    };
  }
  function fieldNames(rows) {
    var names = {};
    rows.forEach(function (row) { Object.keys(row || {}).forEach(function (key) { names[key] = true; }); });
    return Object.keys(names).sort();
  }
  function isPhysicalGroup(group) {
    if (!group) return false;
    return /体育/.test(normalize(group.KZM))
      || /体育/.test(normalize(group.KZM_DISPLAY))
      || /体育/.test(normalize(group.KCLB_DISPLAY))
      || /体育/.test(normalize(group.KCLBDM_DISPLAY))
      || /体育/.test(normalize(group.KCLB))
      || /体育/.test(normalize(group.KCLBMC));
  }
  function groupMetric(group) {
    return isPhysicalGroup(group)
      ? 'credit'
      : (group && ['01', '08', '10', '12'].indexOf(String(group.KCLBDM)) >= 0 ? 'course_count' : 'credit');
  }
  function physicalCourseSlot(value) {
    var match = courseKey(value).match(/^体育课[（(]([1-4])[）)]$/);
    return match ? match[1] : null;
  }
  function isPhysicalCourse(course) {
    return !!(course && physicalCourseSlot(course.courseName));
  }
  function physicalCompletion(courses) {
    var seenSlots = {};
    var completedCount = 0;
    (courses || []).forEach(function (course) {
      if (!course || course.completionStatus !== '已完成') return;
      var slot = physicalCourseSlot(course.courseName);
      if (!slot || seenSlots[slot]) return;
      seenSlots[slot] = true;
      completedCount += 1;
    });
    return {
      count: completedCount,
      credits: completedCount * 0.5
    };
  }
  function groupDepth(group, groups) {
    var depth = 0;
    var current = group;
    var guard = 0;
    while (current && current.FKZH && String(current.FKZH) !== '-1' && guard < 20) {
      current = findGroup(groups, current.FKZH);
      if (!current) break;
      depth += 1;
      guard += 1;
    }
    return depth;
  }
  function descendantGroupIds(group, groups) {
    var ids = {};
    var queue = [group.KZH];
    while (queue.length) {
      var parentId = queue.shift();
      if (!parentId || ids[String(parentId)]) continue;
      ids[String(parentId)] = true;
      groups.forEach(function (candidate) {
        if (equalValue(candidate.FKZH, parentId)) queue.push(candidate.KZH);
      });
    }
    return ids;
  }
  function gapCourse(course) {
    return {
      courseCode: course.courseCode,
      courseGroupCode: course.courseGroupCode,
      courseName: course.courseName,
      credits: course.credits,
      courseNature: course.courseNature,
      courseCategory: course.courseCategory,
      creditType: course.creditType,
      completionStatus: course.completionStatus,
      passed: course.passed,
      status: course.status,
      semester: course.semester,
      score: course.score,
      courseGroupId: course.courseGroupId,
      courseGroupName: course.courseGroupName
    };
  }
  function buildSectionGaps(groups, courses, plan) {
    var uniqueGroups = uniqueRows(groups, 'KZH');
    var sections = uniqueGroups.map(function (group) {
      var isPhysical = isPhysicalGroup(group);
      var metric = null;
      var isOutsidePlan = normalize(group.KZM) === '其他扩展通识课程';
      var usesOutsidePlanCredits = isOutsidePlan && plan && plan.outsidePlanCredits != null;
      var subtreeIds = descendantGroupIds(group, uniqueGroups);
      var related = (courses || []).filter(function (course) {
        return course.courseGroupId != null && subtreeIds[String(course.courseGroupId)];
      });
      var currentTermRelated = related.filter(function (course) {
        return course && course.inCurrentTerm === true && !course.outsidePlan;
      });
      var currentTermCredits = roundCredits(currentTermRelated.reduce(function (sum, course) {
        return sum + (numberValue(course.credits) || 0);
      }, 0));
      var isLeaf = !uniqueGroups.some(function (candidate) { return equalValue(candidate.FKZH, group.KZH); });
      isPhysical = isLeaf && isPhysical;
      metric = isPhysical ? 'credit' : groupMetric(group);
      var physicalStats = isPhysical ? physicalCompletion(related) : null;
      var physicalCompleted = physicalStats ? physicalStats.credits : null;
      var required = isPhysical ? 2 : (usesOutsidePlanCredits ? numberValue(group.YQXF) : (metric === 'course_count' ? numberValue(group.YQMS) : numberValue(group.YQXF)));
      var baseGroupCredits = numberValue(group.WCXF);
      var baseGroupCount = numberValue(group.WCMS);
      var availableCredits = isPhysical
        ? physicalCompleted
        : (usesOutsidePlanCredits
          ? numberValue(plan.outsidePlanCredits)
          : (metric === 'credit' ? (baseGroupCredits == null ? null : roundCredits(baseGroupCredits + currentTermCredits)) : null));
      var rawCompleted = metric === 'course_count'
        ? (baseGroupCount == null ? null : baseGroupCount + currentTermRelated.length)
        : availableCredits;
      var completed = usesOutsidePlanCredits ? availableCredits : rawCompleted;
      var missing = required == null || completed == null ? null : roundCredits(Math.max(required - completed, 0));
      var unresolved = related.filter(function (course) {
        return course.completionStatus === '未完成' || course.completionStatus === '未修读';
      }).map(gapCourse);
      var isRequiredCourseGroup = metric === 'course_count';
      var rule = isPhysical ? 'physical_education_semester_credit' : (isOutsidePlan ? 'outside_plan_credit_threshold' : (isRequiredCourseGroup ? 'required_each_course' : 'elective_credit_threshold'));
      var missingCourses = isRequiredCourseGroup ? unresolved : [];
      var candidateCourses = !isRequiredCourseGroup && isLeaf && missing != null && missing > 0 && !isOutsidePlan ? unresolved : [];
      return {
        name: normalize(group.KZM) || null,
        path: groupPath(group, uniqueGroups),
        courseGroupId: normalize(group.KZH) || null,
        parentCourseGroupId: normalize(group.FKZH) || null,
        level: groupDepth(group, uniqueGroups),
        isLeaf: isLeaf,
        aggregationScope: isLeaf ? 'direct' : 'subtree',
        metric: metric,
        completionRule: rule,
        required: required,
        completed: completed,
        missing: missing,
        ruleSatisfied: missing === 0,
        computedStatus: missing == null ? '待确认' : (missing === 0 ? '已完成' : '未完成'),
        missingCredits: metric === 'credit' ? missing : null,
        requiredCourseCount: isPhysical ? 4 : (metric === 'course_count' ? required : null),
        completedCourseCount: isPhysical && physicalStats ? physicalStats.count : (metric === 'course_count' ? completed : null),
        missingCourseCount: isPhysical && physicalStats && physicalStats.count != null ? Math.max(4 - physicalStats.count, 0) : (metric === 'course_count' ? missing : null),
        missingCourses: missingCourses,
        unresolvedCourseCount: unresolved.length,
        candidateCourses: candidateCourses,
        candidateCourseCount: candidateCourses.length,
        childSections: [],
        candidateCoursesByCategory: {},
        excludedFromCandidateAnalysis: isOutsidePlan,
        gapExplanation: isPhysical
          ? '体育按课程名称区分体育课（1）至体育课（4）四个修读槽位；每个已完成槽位计0.5学分，要求2学分，不按相同课程号合并或按候选数量计算缺口。'
          : (isOutsidePlan
            ? '该板块按培养方案外学分判断；所有不在学生培养方案内的课程均可计入，达到要求学分即完成，不生成后选课程候选。'
            : (isRequiredCourseGroup
              ? '该板块按必修课程逐门判断，missingCourses列出未通过或未修读的必修课程。'
              : '该板块按选修累计学分判断，达到或超过要求学分即完成；candidateCourses仅表示可用于补足缺口的候选，不代表必须全部修读。')),
        groupStatus: normalize(group.SFTG) || null,
        evidence: {
          source: isPhysical ? 'cxscfakz + cxscfakzkc' : (isOutsidePlan ? 'cxscfakz + total.FAWXF' : 'cxscfakz + cxscfakzkc'),
          requirementFields: isPhysical ? ['体育规则：4学期×0.5学分'] : (isOutsidePlan ? ['YQXF', 'total.FAWXF'] : (metric === 'course_count' ? ['YQMS', 'WCMS'] : ['YQXF', 'WCXF'])),
          completionField: isPhysical ? '已完成体育课程按名称编号1至4去重累计' : (isOutsidePlan ? 'FAWXF' : 'SFTG'),
          completionRule: isPhysical
            ? '体育要求2学分；体育课（1）至（4）每个已完成名称编号计0.5学分，缺口为2-已完成体育学分'
            : (isOutsidePlan
              ? '培养方案外课程累计学分FAWXF>=该板块YQXF即完成'
              : (isRequiredCourseGroup ? '必修课程每门均需完成；SFTG=0为未通过，SFTG=1为已完成，SFTG=2为未修读' : '选修课程按累计完成学分判断，已修学分>=要求学分即完成')),
          aggregationWarning: '父板块与子课组存在包含关系，核对总量时不能混合相加。'
        }
      };
    });
    sections.forEach(function (section) {
      var children = sections.filter(function (candidate) {
        return equalValue(candidate.parentCourseGroupId, section.courseGroupId);
      });
      section.childSections = children.map(function (child) {
        return {
          name: child.name,
          path: child.path,
          courseGroupId: child.courseGroupId,
          metric: child.metric,
          required: child.required,
          completed: child.completed,
          missing: child.missing,
          missingCredits: child.missingCredits,
          missingCourseCount: child.missingCourseCount,
          computedStatus: child.computedStatus,
          missingCourses: child.missingCourses,
          candidateCourses: child.candidateCourses,
          candidateCourseCount: child.candidateCourseCount,
          excludedFromCandidateAnalysis: child.excludedFromCandidateAnalysis
        };
      });
      children.forEach(function (child) {
        section.candidateCoursesByCategory[child.name || child.courseGroupId] = child.candidateCourses;
      });
      if (children.length && children.every(function (child) { return child.metric === 'credit'; })) {
        var childCompleted = roundCredits(children.reduce(function (sum, child) { return sum + (Number(child.completed) || 0); }, 0));
        var childCandidates = [];
        children.forEach(function (child) { childCandidates = childCandidates.concat(child.candidateCourses || []); });
        section.completed = childCompleted;
        section.missing = section.required == null ? null : roundCredits(Math.max(section.required - childCompleted, 0));
        section.ruleSatisfied = section.missing === 0;
        section.computedStatus = section.missing == null ? '待确认' : (section.missing === 0 ? '已完成' : '未完成');
        section.missingCredits = section.metric === 'credit' ? section.missing : null;
        section.candidateCourses = dedupe(childCandidates);
        section.candidateCourseCount = section.candidateCourses.length;
      }
    });
    return sections;
  }
  function planSummary(preferredPlanId) {
    var rawRows = getActionRows('cxscfa');
    var candidates = preferredPlanId
      ? rawRows.filter(function (row) { return equalValue(row && row.PYFADM, preferredPlanId); })
      : rawRows.slice();
    if (!candidates.length) candidates = rawRows.slice();
    var plan = null;
    candidates.forEach(function (row) {
      if (!row) return;
      if (!plan) { plan = row; return; }
      var currentEffective = numberValue(plan.WCXF);
      var nextEffective = numberValue(row.WCXF);
      if (nextEffective != null && (currentEffective == null || nextEffective >= currentEffective)) {
        plan = row;
      }
    });
    if (!plan) return null;
    var required = numberValue(plan.YQXF);
    var effective = numberValue(plan.WCXF);
    return {
      planName: normalize(plan.PYFAMC) || null,
      requiredCredits: required,
      actualCredits: numberValue(plan.SJWCXF),
      effectiveCredits: effective,
      selectedCredits: numberValue(plan.XKXF),
      outsidePlanCredits: numberValue(plan.FAWXF),
      recognizedCredits: numberValue(plan.RDXF),
      missingCredits: required == null || effective == null ? null : Math.max(required - effective, 0),
      raw: plan
    };
  }
  function collectExactCourses() {
    var progressRows = getActionRows('cxscfakzkc');
    var definitionRows = getActionRows('pyfakzkccx');
    var scoreRows = getActionRows('xscjcxtjgl');
    var groups = getActionRows('cxscfakz');
    var courses = [];
    progressRows.forEach(function (progress) {
      var definition = findMatchingRow(definitionRows, progress);
      var score = findMatchingRow(scoreRows, progress);
      var group = findGroup(groups, progress.KZH || (definition && definition.KZH));
      courses.push(mergeExactCourse(progress, definition, score, group, groups));
    });
    scoreRows.forEach(function (score) {
      if (!findMatchingRow(progressRows, score)) {
        courses.push(mergeExactCourse(null, findMatchingRow(definitionRows, score), score, null, groups));
      }
    });
    if (!progressRows.length) {
      definitionRows.forEach(function (definition) {
        if (!findMatchingRow(scoreRows, definition)) {
          courses.push(mergeExactCourse(null, definition, null, findGroup(groups, definition.KZH), groups));
        }
      });
    }
    return {
      courses: dedupe(courses),
      groups: groups,
      plan: planSummary(firstValue([progressRows[0], definitionRows[0]], ['PYFADM'])),
      datasetCounts: {
        cxscfakzkc: progressRows.length,
        pyfakzkccx: definitionRows.length,
        xscjcxtjgl: scoreRows.length,
        cxscfakz: groups.length
      },
      datasetFields: {
        cxscfakzkc: fieldNames(progressRows),
        pyfakzkccx: fieldNames(definitionRows),
        xscjcxtjgl: fieldNames(scoreRows),
        cxscfakz: fieldNames(groups)
      }
    };
  }
  function collectNetworkCourses() {
    var output = [];
    var captures = window.__SZU_COURSE_CAPTURE__ || [];
    var exact = collectExactCourses();
    if (!exact.courses.length) captures.forEach(function (item) { walk(item.data, 'network', item.url, output, []); });
    return {
      courses: markOutsidePlanCourses(exact.courses.length ? exact.courses : dedupe(output)),
      count: captures.length,
      urls: captures.map(function (item) { return item.url; }),
      datasetCounts: exact.datasetCounts,
      datasetFields: exact.datasetFields,
      mode: exact.courses.length ? 'targeted-merged' : 'generic-fallback',
      diagnostics: captures.map(function (item) {
        var data = item.data;
        var keys = data && typeof data === 'object' && !Array.isArray(data) ? Object.keys(data).slice(0, 40) : [];
        return { url: item.url, action: item.action || null, source: item.source, status: item.status, topLevelType: Array.isArray(data) ? 'array' : typeof data, topLevelKeys: keys };
      })
    };
  }
  function collectDomCourses() {
    var output = [];
    document.querySelectorAll('table').forEach(function (table) {
      var headerRow = table.tHead && table.tHead.rows[0] ? table.tHead.rows[0] : table.rows[0];
      if (!headerRow) return;
      var headers = Array.prototype.map.call(headerRow.cells, function (cell) { return normalize(cell.innerText); });
      if (!headers.some(function (header) { return /课程(号|名称|总号)|学分/.test(header); })) return;
      Array.prototype.forEach.call(table.rows, function (row) {
        if (row === headerRow) return;
        var cells = Array.prototype.map.call(row.cells, function (cell) { return normalize(cell.innerText); });
        if (cells.length < 2 || cells.join('').indexOf('课程号') >= 0) return;
        var record = {};
        headers.forEach(function (header, index) { if (header) record[header] = cells[index] || null; });
        if (looksLikeCourse(record)) output.push(standardize(record, 'dom', location.pathname));
      });
    });
    return dedupe(output);
  }
  function isPhysicalCurrentTermCourse(course) {
    if (!course) return false;
    return String(course.departmentCode || '') === '33'
      || /体育/.test(normalize(course.departmentName))
      || !!physicalCourseSlot(course.courseName);
  }
  function extractCurrentTermInfo() {
    var dqRows = getActionRows('dqxnxq');
    var currentSemester = normalize(dqRows[0] && (dqRows[0].DM || dqRows[0].XNXQDM)) || null;
    var rawRows = getActionRows('cxxsxkjg');
    if (currentSemester) {
      var semesterRows = rawRows.filter(function (row) {
        return equalValue(row && row.XNXQDM, currentSemester);
      });
      if (semesterRows.length) rawRows = semesterRows;
    }
    var seen = {};
    var courses = [];
    rawRows.forEach(function (row) {
      if (!row || typeof row !== 'object') return;
      var courseCode = normalize(row.KCH || row.YKCH) || null;
      var courseName = normalize(row.KCM || row.KCMC) || null;
      if (!courseCode && !courseName) return;
      var key = courseKey(courseCode) || courseKey(courseName);
      if (seen[key]) return;
      seen[key] = true;
      courses.push({
        courseCode: courseCode,
        courseGroupCode: normalize(row.TYKCBS || row.KCHZ) || null,
        courseName: courseName,
        credits: numberValue(row.XF),
        departmentCode: normalize(row.KKDWDM) || null,
        departmentName: normalize(row.KKDWDM_DISPLAY) || null,
        courseNature: normalize(row.KCXZDM_DISPLAY || row.KCXZ) || null,
        courseCategory: normalize(row.KCLBDM_DISPLAY || row.KCLB) || null,
        semester: normalize(row.XNXQDM_DISPLAY || row.XNXQDM) || currentSemester || null,
        semesterCode: normalize(row.XNXQDM) || currentSemester || null,
        raw: row
      });
    });
    return {
      semester: currentSemester || (courses[0] && courses[0].semesterCode) || null,
      courses: courses
    };
  }
  function applyCurrentTermCourses(courses, plan, currentTerm) {
    var list = (courses || []).map(function (course) { return Object.assign({}, course); });
    var updatedPlan = plan ? Object.assign({}, plan) : null;
    var termCourses = currentTerm && Array.isArray(currentTerm.courses) ? currentTerm.courses : [];
    var consumedIndexes = {};
    var inPlanCurrentTermCredits = 0;
    var outsidePlanCurrentTermCredits = 0;
    var appliedCount = 0;

    function isSameSemester(course, termCourse) {
      if (!course || !termCourse) return false;
      var scoreSemester = course.raw && course.raw.score && course.raw.score.XNXQDM;
      return equalValue(scoreSemester, termCourse.semesterCode)
        || equalValue(course.semester, termCourse.semesterCode)
        || equalValue(course.semester, termCourse.semester);
    }

    function alreadyCompleted(termCourse, isPhysical) {
      if (isPhysical) {
        return list.some(function (course) {
          return isPhysicalCourse(course)
            && course.completionStatus === '已完成'
            && !course.inCurrentTerm
            && isSameSemester(course, termCourse);
        });
      }
      return list.some(function (course) {
        if (!course || course.completionStatus !== '已完成' || course.inCurrentTerm) return false;
        if (equalValue(course.courseCode, termCourse.courseCode)) return true;
        if (equalValue(course.courseGroupCode, termCourse.courseGroupCode)) return true;
        return equalValue(course.courseName, termCourse.courseName);
      });
    }

    function findUnresolvedIndex(matcher) {
      for (var i = 0; i < list.length; i += 1) {
        if (consumedIndexes[i]) continue;
        var candidate = list[i];
        if (!candidate || candidate.outsidePlan) continue;
        if (candidate.completionStatus !== '未完成' && candidate.completionStatus !== '未修读') continue;
        if (matcher(candidate)) return i;
      }
      return -1;
    }

    termCourses.forEach(function (termCourse) {
      var isPhysical = isPhysicalCurrentTermCourse(termCourse);
      if (alreadyCompleted(termCourse, isPhysical)) return;
      var matchedIndex = findUnresolvedIndex(function (candidate) {
        return equalValue(candidate.courseCode, termCourse.courseCode);
      });
      if (matchedIndex < 0 && termCourse.courseGroupCode) {
        matchedIndex = findUnresolvedIndex(function (candidate) {
          return equalValue(candidate.courseGroupCode, termCourse.courseGroupCode);
        });
      }
      if (matchedIndex < 0 && termCourse.courseName) {
        matchedIndex = findUnresolvedIndex(function (candidate) {
          return equalValue(candidate.courseName, termCourse.courseName);
        });
      }
      if (matchedIndex < 0 && isPhysical) {
        matchedIndex = findUnresolvedIndex(function (candidate) {
          return isPhysicalCourse(candidate);
        });
      }
      if (matchedIndex >= 0) {
        consumedIndexes[matchedIndex] = true;
        var target = list[matchedIndex];
        var effectiveCredit = termCourse.credits != null ? termCourse.credits : (numberValue(target.credits) || 0);
        list[matchedIndex] = Object.assign({}, target, {
          completionStatus: '已完成',
          passed: true,
          inCurrentTerm: true,
          originalCompletionStatus: target.completionStatus,
          semester: termCourse.semester || target.semester,
          credits: target.credits != null ? target.credits : termCourse.credits,
          currentTermCourse: {
            courseCode: termCourse.courseCode,
            courseGroupCode: termCourse.courseGroupCode,
            courseName: termCourse.courseName,
            credits: termCourse.credits,
            semester: termCourse.semesterCode || termCourse.semester
          }
        });
        inPlanCurrentTermCredits += effectiveCredit;
        appliedCount += 1;
      } else {
        var outsideCredit = termCourse.credits != null ? termCourse.credits : 0;
        list.push({
          courseCode: termCourse.courseCode,
          courseGroupCode: termCourse.courseGroupCode,
          courseName: termCourse.courseName,
          credits: termCourse.credits,
          courseNature: termCourse.courseNature,
          courseCategory: termCourse.courseCategory || '其他扩展通识课程',
          creditType: null,
          completionStatus: '已完成',
          passed: true,
          inCurrentTerm: true,
          originalCompletionStatus: '未修读',
          status: '本学期在修',
          semester: termCourse.semester,
          score: null,
          earnedCredits: termCourse.credits,
          planId: updatedPlan && updatedPlan.raw ? normalize(updatedPlan.raw.PYFADM) || null : null,
          courseGroupId: null,
          courseGroupName: '通识模块 / 扩展通识选修课 / 其他扩展通识课程',
          outsidePlan: true,
          source: ['cxxsxkjg'],
          raw: { currentTerm: termCourse.raw }
        });
        outsidePlanCurrentTermCredits += outsideCredit;
        appliedCount += 1;
      }
    });

    if (updatedPlan) {
      updatedPlan.schoolOutsidePlanCredits = updatedPlan.outsidePlanCredits;
      if (outsidePlanCurrentTermCredits > 0) {
        updatedPlan.outsidePlanCredits = updatedPlan.outsidePlanCredits == null
          ? roundCredits(outsidePlanCurrentTermCredits)
          : roundCredits(updatedPlan.outsidePlanCredits + outsidePlanCurrentTermCredits);
      }
      updatedPlan.currentTermInPlanCredits = roundCredits(inPlanCurrentTermCredits);
      updatedPlan.currentTermOutsidePlanCredits = roundCredits(outsidePlanCurrentTermCredits);
      updatedPlan.currentTermAppliedCount = appliedCount;
    }

    return {
      courses: list,
      plan: updatedPlan,
      currentTerm: {
        semester: currentTerm ? currentTerm.semester : null,
        count: termCourses.length,
        appliedCount: appliedCount,
        inPlanCredits: roundCredits(inPlanCurrentTermCredits),
        outsidePlanCredits: roundCredits(outsidePlanCurrentTermCredits),
        courses: termCourses.map(function (course) {
          return {
            courseCode: course.courseCode,
            courseGroupCode: course.courseGroupCode,
            courseName: course.courseName,
            credits: course.credits,
            departmentName: course.departmentName,
            courseNature: course.courseNature,
            courseCategory: course.courseCategory,
            semester: course.semesterCode || course.semester
          };
        })
      }
    };
  }
  function applyRuleAdjustedTotal(plan, sectionGaps) {
    if (!plan) return null;
    var adjusted = Object.assign({}, plan);
    var outsideSection = (sectionGaps || []).find(function (section) {
      return section.completionRule === 'outside_plan_credit_threshold';
    });
    var outsideApplied = outsideSection && outsideSection.required != null && outsideSection.completed != null
      ? Math.min(outsideSection.required, outsideSection.completed)
      : 0;
    var inPlanCurrentTermCredits = Number(plan.currentTermInPlanCredits) || 0;
    adjusted.schoolEffectiveCredits = plan.effectiveCredits;
    adjusted.schoolMissingCredits = plan.missingCredits;
    adjusted.outsidePlanCreditsApplied = roundCredits(outsideApplied);
    adjusted.ruleAdjustedEffectiveCredits = plan.effectiveCredits == null
      ? null
      : roundCredits(Math.min(plan.requiredCredits == null ? Infinity : plan.requiredCredits, plan.effectiveCredits + inPlanCurrentTermCredits + outsideApplied));
    adjusted.ruleAdjustedMissingCredits = plan.requiredCredits == null || adjusted.ruleAdjustedEffectiveCredits == null
      ? null
      : roundCredits(Math.max(plan.requiredCredits - adjusted.ruleAdjustedEffectiveCredits, 0));
    return adjusted;
  }
  function collect() {
    var lines = pageText().split(/\n+/).map(function (line) { return line.trim(); }).filter(Boolean);
    var detail = lines.filter(function (line) { return /要求(?:学分|门数)/.test(line) && /缺/.test(line); });
    var identity = lines.find(function (line) { return /-学业完成详情/.test(line); }) || null;
    var totalLine = lines.find(function (line) { return /主辅修应修总学分/.test(line); }) || null;
    var planLine = lines.find(function (line) { return /培养方案$/.test(line) || /级.*培养方案/.test(line); }) || null;
    var network = collectNetworkCourses();
    var baseCourses = network.courses.length ? network.courses : markOutsidePlanCourses(collectDomCourses());
    var exact = collectExactCourses();
    if (exact.plan && (!exact.plan.effectiveCredits || exact.plan.effectiveCredits <= 0) && exact.groups && exact.groups.length) {
      var uniqueGroups = uniqueRows(exact.groups, 'KZH');
      var leafGroups = uniqueGroups.filter(function (group) {
        return !uniqueGroups.some(function (candidate) { return equalValue(candidate.FKZH, group.KZH); });
      });
      var leafEffectiveSum = roundCredits(leafGroups.reduce(function (sum, group) {
        if (normalize(group.KZM) === '其他扩展通识课程') return sum;
        return sum + (numberValue(group.WCXF) || 0);
      }, 0));
      if (leafEffectiveSum > 0) {
        exact.plan.effectiveCredits = leafEffectiveSum;
        exact.plan.missingCredits = exact.plan.requiredCredits == null ? null : roundCredits(Math.max(exact.plan.requiredCredits - leafEffectiveSum, 0));
      }
    }
    var currentTermInfo = extractCurrentTermInfo();
    var mergedWithCurrentTerm = applyCurrentTermCourses(baseCourses, exact.plan, currentTermInfo);
    var courses = mergedWithCurrentTerm.courses;
    var apiPlan = mergedWithCurrentTerm.plan;
    var sectionGaps = buildSectionGaps(exact.groups, courses, apiPlan);
    var courseSummary = courses.reduce(function (summary, course) {
      if (course.completionStatus === '已完成') summary.completed += 1;
      else if (course.completionStatus === '未完成') summary.incomplete += 1;
      else if (course.completionStatus === '未修读') summary.notTaken += 1;
      else summary.unknown += 1;
      return summary;
    }, { total: courses.length, completed: 0, incomplete: 0, notTaken: 0, unknown: 0 });
    return {
      schemaVersion: 1,
      fieldDescriptions: fieldDescriptions,
      collectedAt: new Date().toISOString(),
      source: location.origin + location.pathname,
      student: identity,
      plan: planLine,
      total: apiPlan ? applyRuleAdjustedTotal(apiPlan, sectionGaps) : (totalLine ? {
        requiredCredits: parsePair(totalLine, '应修总学分'),
        effectiveCredits: parsePair(totalLine, '有效总学分'),
        missingCredits: parsePair(totalLine, '缺总学分'),
        raw: totalLine
      } : null),
      currentTerm: mergedWithCurrentTerm.currentTerm,
      categories: sectionGaps,
      sectionGaps: sectionGaps,
      courseSummary: courseSummary,
      courses: courses,
      rawText: pageText(),
      capture: {
        responseCount: network.count,
        endpoints: network.urls,
        diagnostics: network.diagnostics,
        datasetCounts: network.datasetCounts,
        datasetFields: network.datasetFields,
        mode: network.mode,
        targetedStatus: state.targetedStatus || null,
        targetedDetail: state.targetedDetail || null,
        courseSource: network.courses.length ? network.mode : 'dom'
      }
    };
  }
  function download(name, content, type) {
    var blob = new Blob([content], { type: type });
    var url = URL.createObjectURL(blob);
    var anchor = document.createElement('a');
    anchor.href = url; anchor.download = name; anchor.click();
    setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
  }
  function csv(result) {
    var columns = ['courseCode', 'courseGroupCode', 'courseName', 'credits', 'courseNature', 'courseCategory', 'creditType', 'completionStatus', 'passed', 'status', 'semester', 'score', 'earnedCredits', 'courseGroupName', 'outsidePlan'];
    var rows = [columns].concat(result.courses.map(function (course) { return columns.map(function (column) { return course[column]; }); }));
    return rows.map(function (row) { return row.map(function (cell) { return '"' + String(cell == null ? '' : cell).replace(/"/g, '""') + '"'; }).join(','); }).join('\n');
  }
  var ACADEMIC_RESULT_KEY = 'szu-course-helper:academic-progress:v1';
  function isValidAcademicResult(result) {
    return !!(result && result.total && result.total.requiredCredits != null
      && Array.isArray(result.sectionGaps) && result.sectionGaps.length > 0
      && Array.isArray(result.courses) && result.courses.length > 0);
  }
  function saveAcademicResult(result) {
    if (!isValidAcademicResult(result)) return;
    try {
      if (typeof GM_setValue === 'function') {
        var compact = Object.assign({}, result, { rawText: '' });
        GM_setValue(ACADEMIC_RESULT_KEY, JSON.stringify(compact));
      }
    } catch (error) {
      console.warn('[SZU Course Helper] unable to save academic result', error);
    }
  }
  function normalizeAcademicResult(result) {
    if (!result) return null;
    var normalized = Object.assign({}, result);
    normalized.courses = (result.courses || []).map(function (course) {
      if (normalize(course.courseGroupName)) return Object.assign({}, course, { outsidePlan: course.outsidePlan === true });
      return Object.assign({}, course, {
        courseGroupName: '通识模块 / 扩展通识选修课 / 其他扩展通识课程',
        outsidePlan: true
      });
    });
    return normalized;
  }
  function loadAcademicResult() {
    try {
      if (typeof GM_getValue !== 'function') return null;
      var raw = GM_getValue(ACADEMIC_RESULT_KEY, null);
      return raw ? normalizeAcademicResult(JSON.parse(raw)) : null;
    } catch (error) {
      console.warn('[SZU Course Helper] unable to load academic result', error);
      return null;
    }
  }
  function responseRows(response, action) {
    var dataset = response && response.datas && response.datas[action];
    if (dataset && Array.isArray(dataset.rows)) return dataset.rows;
    if (response && Array.isArray(response.rows)) return response.rows;
    return [];
  }
  function chooseAcademicPlan(personalPlans, summaryPlans, existingResult, studentId) {
    var existingRaw = existingResult && existingResult.total && existingResult.total.raw;
    var existingPlanId = existingRaw && equalValue(existingRaw.XH, studentId) ? normalize(existingRaw.PYFADM) : '';
    var summaryById = {};
    (summaryPlans || []).forEach(function (plan) {
      if (normalize(plan.PYFADM)) summaryById[normalize(plan.PYFADM)] = plan;
    });
    var candidates = (personalPlans || []).filter(function (plan) {
      return normalize(plan.PYFADM) && summaryById[normalize(plan.PYFADM)];
    });
    if (!candidates.length) candidates = personalPlans || [];
    var selected = candidates.find(function (plan) { return equalValue(plan.PYFADM, existingPlanId); })
      || candidates.find(function (plan) {
        return String(plan.XDLXDM || '') === '01' || /主修/.test(normalize(plan.XDLXDM_DISPLAY));
      })
      || candidates[0]
      || (summaryPlans || []).find(function (plan) { return equalValue(plan.PYFADM, existingPlanId); })
      || (summaryPlans || [])[0]
      || null;
    return selected ? normalize(selected.PYFADM) : null;
  }
  function setSelectionFetchState(status, detail) {
    selectionFetchState.status = status;
    selectionFetchState.detail = detail || null;
    if (typeof state.selectionRefresh === 'function') state.selectionRefresh();
  }
  function directAcademicResult(studentId, planId) {
    var result = collect();
    if (!result.total || !result.total.planName) throw new Error('未获取到培养方案汇总数据');
    if (!result.courses || !result.courses.length) throw new Error('未获取到培养方案课程数据');
    result.student = result.student || studentId;
    result.plan = result.total.planName || result.plan;
    result.capture.directFromSelectionPage = true;
    result.capture.requestedStudentId = studentId;
    result.capture.requestedPlanId = planId;
    saveAcademicResult(result);
    state.lastResult = result;
    state.courses = result.courses;
    state.capturedResponses = result.capture.responseCount;
    return result;
  }
  function fetchAcademicFromSelectionPage() {
    if (selectionFetchState.status === 'loading' || selectionFetchState.status === 'waiting_permission') return;
    var student = selectionStudentInfo();
    if (!student || !student.studentId) {
      setSelectionFetchState('error', { message: '未读取到选课系统中的当前学号，请重新登录选课系统后重试' });
      return;
    }
    var existingResult = loadAcademicResult();
    clearAcademicCaptures();
    setSelectionFetchState('waiting_permission', { message: '正在请求访问ehall.szu.edu.cn的权限' });
    var common = { XH: student.studentId, BYNJDM: '-', SCLBDM: '04', pageSize: '1000', pageNumber: '1' };
    var personalResponse;
    var summaryResponse;
    Promise.all([
      gmRequestAction('grpyfacx', { XH: student.studentId, pageSize: '1000', pageNumber: '1' }),
      gmRequestAction('cxscfa', common)
    ]).then(function (responses) {
      personalResponse = responses[0];
      summaryResponse = responses[1];
      var personalPlans = responseRows(personalResponse, 'grpyfacx');
      var summaryPlans = responseRows(summaryResponse, 'cxscfa');
      var planId = chooseAcademicPlan(personalPlans, summaryPlans, existingResult, student.studentId);
      if (!planId) throw new Error('学业完成接口没有返回可用的培养方案');
      setSelectionFetchState('loading', { message: '已获授权，正在读取培养方案课程和成绩', planId: planId });
      var planCommon = Object.assign({}, common, { PYFADM: planId });
      return Promise.all([
        gmRequestAction('cxscfa', planCommon),
        gmRequestAction('cxscfakz', planCommon),
        gmRequestAction('cxscfakzkc', Object.assign({}, planCommon, { '*order': '+SFTG' })),
        gmRequestAction('pyfakzkccx', { PYFADM: planId, pageSize: '1000', pageNumber: '1' }),
        gmRequestAction('xscjcxtjgl', { XH: student.studentId, '*order': '+XNXQDM', pageSize: '1000', pageNumber: '1' }),
        gmRequestAction('dqxnxq', {}).catch(function () { return null; }),
        gmRequestAction('cxxsxkjg', { XH: student.studentId, pageSize: '1000', pageNumber: '1' }).catch(function () { return null; })
      ]).then(function () { return planId; });
    }).then(function (planId) {
      var result = directAcademicResult(student.studentId, planId);
      setSelectionFetchState('success', {
        message: '已直接获取并更新学业完成数据',
        courseCount: result.courses.length,
        currentTermCount: result.currentTerm ? result.currentTerm.appliedCount : 0,
        planName: result.total.planName
      });
    }).catch(function (error) {
      console.warn('[SZU Course Helper] direct academic request failed', error);
      setSelectionFetchState('error', {
        message: error && error.message ? error.message : '获取学业完成数据失败',
        hint: '请确认Tampermonkey已允许访问ehall.szu.edu.cn，并且当前浏览器已登录深圳大学网上办事大厅'
      });
    });
  }
  function courseKey(value) {
    return normalize(value).replace(/\s+/g, '');
  }
  function addMatch(index, key, entry) {
    var normalized = courseKey(key);
    if (!normalized) return;
    if (!index[normalized]) index[normalized] = [];
    index[normalized].push(entry);
  }
  var physicalSelectionCodes = Object.create(null);
  function rememberPhysicalSelectionRows() {
    document.querySelectorAll('#cvSportCourse .cv-row[coursenumber]').forEach(function (row) {
      var code = courseKey(row.getAttribute('coursenumber'));
      if (code) physicalSelectionCodes[code] = true;
    });
  }
  function isPhysicalSelectedCourse(course) {
    return !!course && (course.selectionCategory === 'TYKC' || physicalSelectionCodes[courseKey(course.courseCode)] === true);
  }
  function buildAcademicIndex(result) {
    var index = { courses: {}, requirements: {}, names: {}, sections: [] };
    if (!result) return index;
    index.sections = (result.sectionGaps || []).filter(function (section) { return section.isLeaf; });
    var physicalCourses = (result.courses || []).filter(isPhysicalCourse);
    var physicalStats = physicalCompletion(physicalCourses);
    var physicalParent = index.sections.find(function (section) {
      return physicalCourses.some(function (course) { return equalValue(section.courseGroupId, course.courseGroupId); });
    });
    var selectedPhysical = (result.selectedCourses || []).filter(isPhysicalSelectedCourse);
    index.physicalSection = {
      name: '体育', courseGroupId: '__physical_progress__',
      parentCourseGroupId: physicalParent ? physicalParent.courseGroupId : null,
      isLeaf: true, metric: 'credit', completionRule: 'physical_education_semester_credit',
      required: 2, completed: physicalStats.credits, missing: 2 - physicalStats.credits,
      requiredCourseCount: 4, completedCourseCount: physicalStats.count, missingCourseCount: 4 - physicalStats.count,
      selectedLoaded: result.selectedLoaded === true, selectedCount: selectedPhysical.length,
      selectedCredits: selectedPhysical.reduce(function (sum, course) { return sum + (numberValue(course.credits) || 0); }, 0)
    };
    function sectionForCourse(course) {
      return index.sections.find(function (section) {
        return equalValue(section.courseGroupId, course.courseGroupId) || equalValue(section.path, course.courseGroupName);
      }) || null;
    }
    function addNameMatch(target, course, entry) {
      var name = courseKey(course && course.courseName);
      if (!name) return;
      if (!target[name]) target[name] = [];
      target[name].push(entry);
    }
    (result.courses || []).forEach(function (course) {
      var entry = { kind: 'course', course: course, section: sectionForCourse(course) };
      addMatch(index.courses, course.courseCode, entry);
      addMatch(index.courses, course.courseGroupCode, entry);
      addNameMatch(index.names, course, entry);
      if (course.currentTermCourse) {
        addMatch(index.courses, course.currentTermCourse.courseCode, entry);
        addMatch(index.courses, course.currentTermCourse.courseGroupCode, entry);
        addNameMatch(index.names, course.currentTermCourse, entry);
      }
    });
    index.sections.forEach(function (section) {
      (section.missingCourses || []).forEach(function (course) {
        var entry = { kind: 'required', course: course, section: section };
        addMatch(index.requirements, course.courseCode, entry);
        addMatch(index.requirements, course.courseGroupCode, entry);
        addNameMatch(index.names, course, entry);
      });
      (section.candidateCourses || []).forEach(function (course) {
        var entry = { kind: 'candidate', course: course, section: section };
        addMatch(index.requirements, course.courseCode, entry);
        addMatch(index.requirements, course.courseGroupCode, entry);
        addNameMatch(index.names, course, entry);
      });
    });
    return index;
  }
  function selectedField(record, names) {
    var keys = Object.keys(record || {});
    for (var i = 0; i < names.length; i += 1) {
      var wanted = String(names[i]).toLowerCase();
      var key = keys.find(function (candidate) { return String(candidate).toLowerCase() === wanted; });
      if (key != null && record[key] != null && record[key] !== '') return record[key];
    }
    return null;
  }
  function selectedCourseCode(value) {
    var text = normalize(value);
    var match = text.match(/^([0-9A-Za-z]+)/);
    return courseKey(match ? match[1] : text) || null;
  }
  function standardizeSelectedCourse(record, source) {
    if (!record || typeof record !== 'object') return null;
    var courseCode = selectedField(record, ['courseNumber', 'courseCode', 'courseNo', 'KCH', 'YKCH']);
    var courseGroupCode = selectedField(record, ['courseTotalNumber', 'courseGroupCode', 'courseTotal', 'courseTotalNo', 'TYKCBS']);
    var courseName = selectedField(record, ['courseName', 'courseTitle', 'title', 'KCM', 'KCMC']);
    var credits = selectedField(record, ['credit', 'credits', 'courseCredit', 'XF', 'QDXF']);
    if (courseCode == null && courseName == null) return null;
    return {
      selectionCategory: normalize(selectedField(record, ['teachingClassType', 'selectionCategory'])),
      courseCode: selectedCourseCode(courseCode),
      courseGroupCode: courseKey(courseGroupCode) || null,
      courseName: normalize(courseName) || null,
      credits: numberValue(credits),
      source: source || 'selected'
    };
  }
  function dedupeSelectedCourses(courses) {
    var map = {};
    (courses || []).forEach(function (course) {
      if (!course) return;
      var key = course.courseCode || [course.courseName, course.credits].join('|');
      if (!key || key === '|') return;
      var existing = map[key];
      if (!existing) { map[key] = course; return; }
      var preferred = existing.source === 'dom' && course.source !== 'dom' ? course : existing;
      var other = preferred === course ? existing : course;
      var merged = Object.assign({}, preferred);
      Object.keys(other).forEach(function (field) {
        if (merged[field] == null || merged[field] === '') merged[field] = other[field];
      });
      map[key] = merged;
    });
    return Object.keys(map).map(function (key) { return map[key]; });
  }
  function selectedResponseRows(data) {
    var candidates = [
      data && data.dataList,
      data && data.rows,
      data && data.data && data.data.dataList,
      data && data.data && data.data.rows,
      data && data.data && data.data.list,
      Array.isArray(data) ? data : null
    ];
    for (var i = 0; i < candidates.length; i += 1) {
      if (Array.isArray(candidates[i])) return candidates[i];
    }
    return [];
  }
  function selectedEndpointUrl() {
    var base = normalize(window.BaseUrl);
    if (base) return /^https?:\/\//i.test(base) ? base.replace(/\/$/, '') + '/sys/xsxkapp/elective/courseResult.do' : location.origin + '/' + base.replace(/^\/+|\/+$/g, '') + '/sys/xsxkapp/elective/courseResult.do';
    return location.origin + '/xsxkapp/sys/xsxkapp/elective/courseResult.do';
  }
  function fetchSelectedCourses() {
    if (state.selectedApiStatus === 'loading') return;
    var student = selectionStudentInfo();
    if (!student || !student.studentId) return;
    state.selectedApiStatus = 'loading';
    state.selectedApiError = null;
    var body = new URLSearchParams();
    body.append('studentCode', student.studentId);
    fetch(selectedEndpointUrl() + '?timetemp=' + Date.now(), {
      method: 'POST',
      credentials: 'include',
      headers: {
        'Accept': 'application/json, text/javascript, */*; q=0.01',
        'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
        'token': sessionStorage.getItem('token') || ''
      },
      body: body.toString()
    }).then(function (response) {
      if (!response.ok) throw new Error('courseResult.do: HTTP ' + response.status);
      return response.text();
    }).then(function (text) {
      var data = parseResponseBody(text);
      if (!data) throw new Error('courseResult.do: 返回内容不是JSON');
      var rows = selectedResponseRows(data);
      state.selectedApiCourses = dedupeSelectedCourses(rows.map(function (row) { return standardizeSelectedCourse(row, 'direct'); }).filter(Boolean));
      state.selectedApiLoaded = true;
      state.selectedApiStatus = 'success';
      if (typeof state.selectionRefresh === 'function') state.selectionRefresh();
    }).catch(function (error) {
      state.selectedApiStatus = 'error';
      state.selectedApiError = error && error.message ? error.message : '已选课程接口请求失败';
      if (typeof state.selectionRefresh === 'function') state.selectionRefresh();
    });
  }
  function collectSelectedCourses() {
    var courses = (state.selectedApiCourses || []).slice();
    var responseFound = state.selectedApiLoaded === true;
    (window.__SZU_COURSE_CAPTURE__ || []).forEach(function (item) {
      var url = String(item && item.url || '');
      if (!/\/courseResult\.do(?:$|[?])|\/selectedcourse\.do(?:$|[?])/.test(url)) return;
      responseFound = true;
      selectedResponseRows(item && item.data).forEach(function (row) {
        var course = standardizeSelectedCourse(row, 'network');
        if (course) courses.push(course);
      });
    });
    var selectionRoot = document.querySelector('#cvSelectCourse');
    var domRows = selectionRoot
      ? selectionRoot.querySelectorAll('#cvTbody tr, table tbody tr')
      : [];
    if (selectionRoot) {
      Array.prototype.forEach.call(domRows, function (row) {
        var cells = row.querySelectorAll('td');
        var firstCell = cells[0];
        var divs = firstCell ? firstCell.querySelectorAll('div') : [];
        var codeNode = row.querySelector('.cv-num, .cv-number-col, .cv-school-number-col');
        var codeText = codeNode ? normalize(codeNode.textContent) : (divs[0] ? normalize(divs[0].textContent) : '');
        var codeMatch = codeText.match(/^([0-9A-Za-z]+)/);
        var nameNode = row.querySelector('.cv-course, .cv-title-col, .cv-school-title-col');
        var name = selectionSourceText(nameNode || divs[1]);
        var creditNode = row.querySelector('.cv-credit-col, .cv-credit-type-col');
        var creditText = creditNode ? normalize(creditNode.textContent) : (cells[3] ? normalize(cells[3].textContent) : null);
        var course = standardizeSelectedCourse({
          courseNumber: codeMatch ? codeMatch[1] : null,
          courseName: name,
          credit: creditText
        }, 'dom');
        if (course) courses.push(course);
      });
    }
    return {
      loaded: responseFound || state.selectedApiLoaded === true || domRows.length > 0,
      courses: dedupeSelectedCourses(courses)
    };
  }
  function selectedCourseSection(index, selected) {
    if (isPhysicalSelectedCourse(selected)) return index.physicalSection || null;
    var keys = [selected.courseCode, selected.courseGroupCode];
    for (var i = 0; i < keys.length; i += 1) {
      var normalized = courseKey(keys[i]);
      if (!normalized) continue;
      var matches = uniqueMatches(index.courses[normalized]);
      var sectionMatch = matches.find(function (match) { return !!match.section; });
      if (sectionMatch) return sectionMatch.section;
      var requirementMatches = uniqueMatches(index.requirements[normalized]);
      var requirementMatch = requirementMatches.find(function (match) { return !!match.section; });
      if (requirementMatch) return requirementMatch.section;
    }
    var nameMatches = uniqueMatches(index.names[courseKey(selected.courseName)]);
    var namedSections = [];
    nameMatches.forEach(function (match) {
      if (!match.section) return;
      var key = String(match.section.courseGroupId || match.section.path || match.section.name);
      if (namedSections.every(function (section) { return String(section.courseGroupId || section.path || section.name) !== key; })) {
        namedSections.push(match.section);
      }
    });
    return namedSections.length === 1 ? namedSections[0] : null;
  }
  function addSelectionStats(stats, section, selected) {
    if (!section || !section.isLeaf) return;
    var key = String(section.courseGroupId || section.path || section.name);
    if (!stats[key]) stats[key] = { count: 0, credits: 0 };
    stats[key].count += 1;
    if (selected.credits != null) stats[key].credits += selected.credits;
  }
  function enrichWithSelectedCourses(result, selectedSnapshot) {
    if (!result) return result;
    var selected = selectedSnapshot || { loaded: false, courses: [] };
    var index = buildAcademicIndex(result);
    var stats = {};
    (selected.courses || []).forEach(function (course) {
      var section = selectedCourseSection(index, course);
      addSelectionStats(stats, section, course);
      if (section && section.courseGroupId === '__physical_progress__') {
        var parent = index.sections.find(function (candidate) {
          return equalValue(candidate.courseGroupId, section.parentCourseGroupId);
        });
        addSelectionStats(stats, parent, course);
      }
    });
    var enriched = Object.assign({}, result, {
      selectedLoaded: selected.loaded === true,
      selectedCourses: selected.courses || []
    });
    enriched.sectionGaps = (result.sectionGaps || []).map(function (section) {
      var key = String(section.courseGroupId || section.path || section.name);
      var current = stats[key] || { count: 0, credits: 0 };
      return Object.assign({}, section, {
        selectedLoaded: selected.loaded === true,
        selectedCount: current.count,
        selectedCredits: current.credits
      });
    });
    return enriched;
  }
  function uniqueMatches(matches) {
    var seen = {};
    return (matches || []).filter(function (match) {
      var course = match.course || {};
      var section = match.section || {};
      var key = [match.kind, section.courseGroupId || section.path, course.courseCode, course.courseGroupCode].join('|');
      if (seen[key]) return false;
      seen[key] = true;
      return true;
    });
  }
  function selectionSourceText(node) {
    if (!node) return null;
    var copy = node.cloneNode(true);
    copy.querySelectorAll('.szu-academic-match-list').forEach(function (annotation) { annotation.remove(); });
    return normalize(copy.textContent);
  }
  function rowCourse(row) {
    function text(selector) {
      var node = row.querySelector(selector);
      return selectionSourceText(node);
    }
    var detail = row.querySelector('.cv-detail[data-num]');
    var choice = row.querySelector('.cv-choice[number]');
    return {
      courseCode: courseKey(row.getAttribute('coursenumber') || (detail && detail.getAttribute('data-num')) || (choice && choice.getAttribute('number'))) || null,
      courseGroupCode: text('.cv-courseTotalNumber'),
      courseName: text('.cv-course, .cv-title-col, .cv-school-title-col'),
      credits: numberValue(text('.cv-credit-col')),
      courseNature: text('.cv-nature'),
      courseCategory: text('.cv-type'),
      courseGroupName: '通识模块 / 扩展通识选修课 / 其他扩展通识课程',
      outsidePlan: true
    };
  }
  function isCompletedAcademicCourse(course) {
    return course && (course.completionStatus === '已完成' || course.passed === true);
  }
  function rowSection(index, row) {
    var rowData = rowCourse(row);
    var category = normalize(rowData.courseCategory);
    if (!category) return null;
    return index.sections.find(function (section) {
      var name = normalize(section.name);
      return name === category || name.indexOf(category) === 0 || category.indexOf(name) === 0;
    }) || null;
  }
  function findAcademicMatches(index, row) {
    var rowData = rowCourse(row);
    if (row.closest('#cvSportCourse') || physicalSelectionCodes[courseKey(rowData.courseCode)]) {
      var physicalSection = index.physicalSection || null;
      return [{
        kind: physicalSection && physicalSection.missing === 0 ? 'section_complete' : 'section_progress',
        course: Object.assign({}, rowData, { courseGroupName: '体育', outsidePlan: false }),
        section: physicalSection
      }];
    }
    var keys = [rowData.courseCode];
    var totalNode = row.querySelector('.cv-courseTotalNumber');
    if (totalNode) keys.push(totalNode.textContent);
    for (var i = 0; i < keys.length; i += 1) {
      var normalized = courseKey(keys[i]);
      if (!normalized) continue;
      var courses = uniqueMatches(index.courses[normalized]);
      var completedCourses = courses.filter(function (match) { return isCompletedAcademicCourse(match.course); });
      var requirements = uniqueMatches(index.requirements[normalized]);
      if (completedCourses.length) {
        return completedCourses.map(function (match) {
          return { kind: 'completed_course', course: match.course, section: match.section };
        });
      }
      var keySection = requirements.length ? requirements[0].section : (courses.length ? courses[0].section : null);
      if (keySection && keySection.metric === 'credit' && keySection.missing === 0) {
        return [{ kind: 'section_complete', course: rowCourse(row), section: keySection }];
      }
      if (requirements.length) return requirements;
    }
    var rowName = courseKey(rowCourse(row).courseName);
    var nameMatches = uniqueMatches(index.names[rowName]);
    var namedSections = [];
    nameMatches.forEach(function (match) {
      if (!match.section) return;
      var key = String(match.section.courseGroupId || match.section.path || match.section.name);
      if (namedSections.every(function (section) { return String(section.courseGroupId || section.path || section.name) !== key; })) {
        namedSections.push(match.section);
      }
    });
    if (namedSections.length === 1) {
      var namedSection = namedSections[0];
      var namedCompleted = nameMatches.filter(function (match) {
        return match.section === namedSection && isCompletedAcademicCourse(match.course);
      });
      if (namedCompleted.length) return [{ kind: 'completed_course', course: namedCompleted[0].course, section: namedSection }];
      if (namedSection.metric === 'credit' && namedSection.missing === 0) {
        return [{ kind: 'section_complete', course: rowCourse(row), section: namedSection }];
      }
      var namedRequirements = nameMatches.filter(function (match) { return match.section === namedSection && match.kind !== 'course'; });
      if (namedRequirements.length) return namedRequirements;
    }
    var matchedSection = rowSection(index, row);
    var outsideSection = index.sections.find(function (section) {
      return section.completionRule === 'outside_plan_credit_threshold' || normalize(section.name) === '其他扩展通识课程';
    }) || null;
    var section = matchedSection || outsideSection;
    if (section && section.metric === 'credit' && section.missing === 0) {
      return [{ kind: 'section_complete', course: rowCourse(row), section: section }];
    }
    if (matchedSection && matchedSection !== outsideSection) {
      return [{
        kind: matchedSection.metric === 'course_count' ? 'required' : 'candidate',
        course: Object.assign({}, rowData, {
          courseGroupName: matchedSection.path || matchedSection.name,
          outsidePlan: false
        }),
        section: matchedSection
      }];
    }
    return [{ kind: 'outside', course: rowCourse(row), section: outsideSection }];
  }
  function loadSelectionUiState() {
    if (selectionUiState.loaded) return;
    selectionUiState.loaded = true;
    try {
      if (typeof GM_getValue !== 'function') return;
      var raw = GM_getValue(SELECTION_UI_KEY, null);
      if (!raw) return;
      var saved = typeof raw === 'string' ? JSON.parse(raw) : raw;
      if (saved && ['light', 'dark', 'system'].indexOf(saved.theme) >= 0) selectionUiState.theme = saved.theme;
      selectionUiState.minimized = saved && saved.minimized === true;
    } catch (error) {
      console.warn('[SZU Course Helper] unable to load selection UI state', error);
    }
  }
  function saveSelectionUiState() {
    try {
      if (typeof GM_setValue === 'function') GM_setValue(SELECTION_UI_KEY, JSON.stringify({
        minimized: selectionUiState.minimized === true,
        theme: ['light', 'dark', 'system'].indexOf(selectionUiState.theme) >= 0 ? selectionUiState.theme : 'system'
      }));
    } catch (error) {
      console.warn('[SZU Course Helper] unable to save selection UI state', error);
    }
  }
  function panelIcon(name) {
    var icons = {
      github: '<path d="M9 19c-5 1.5-5-2.5-7-3m14 6v-3.87a3.37 3.37 0 0 0-.94-2.61c3.14-.35 6.44-1.54 6.44-7A5.44 5.44 0 0 0 20 4.77 5.07 5.07 0 0 0 19.91 1S18.73.65 16 2.48a13.38 13.38 0 0 0-7 0C6.27.65 5.09 1 5.09 1A5.07 5.07 0 0 0 5 4.77a5.44 5.44 0 0 0-1.5 3.78c0 5.42 3.3 6.61 6.44 7A3.37 3.37 0 0 0 9 18.13V22"/>',
      light: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M4.93 4.93l1.42 1.42m11.3 11.3 1.42 1.42M2 12h2m16 0h2M4.93 19.07l1.42-1.42m11.3-11.3 1.42-1.42"/>',
      dark: '<path d="M20.985 12.486a9 9 0 1 1-9.473-9.472c.405-.022.617.46.402.803a6.25 6.25 0 0 0 8.268 8.268c.344-.215.825-.004.803.401"/>',
      system: '<rect width="20" height="14" x="2" y="3" rx="2"/><path d="M8 21h8m-4-4v4"/>',
      refresh: '<path d="M3 12a9 9 0 0 1 15.36-6.36L21 8M21 3v5h-5M21 12a9 9 0 0 1-15.36 6.36L3 16m5 0H3v5"/>',
      minimize: '<path d="M5 12h14"/>',
      restore: '<path d="M8 3H5a2 2 0 0 0-2 2v3m13-5h3a2 2 0 0 1 2 2v3M3 16v3a2 2 0 0 0 2 2h3m13-5v3a2 2 0 0 1-2 2h-3"/>'
    };
    return '<svg class="szu-panel-icon" xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + (icons[name] || '') + '</svg>';
  }
  function selectionThemeControlsHtml() {
    var themes = [
      { value: 'light', label: '浅色' },
      { value: 'dark', label: '深色' },
      { value: 'system', label: '系统' }
    ];
    return '<div class="szu-academic-theme-controls" role="group" aria-label="主题模式">' + themes.map(function (theme) {
      var active = selectionUiState.theme === theme.value ? ' is-active' : '';
      return '<button type="button" class="szu-academic-theme-button' + active + '" data-szu-theme="' + theme.value + '" title="使用' + theme.label + '主题" aria-label="' + theme.label + '主题" aria-pressed="' + (selectionUiState.theme === theme.value) + '">' + panelIcon(theme.value) + '</button>';
    }).join('') + '</div>';
  }
  function sectionProgressText(section) {
    if (!section) return '';
    var unit = section.metric === 'course_count' ? '门' : '学分';
    var required = section.required == null ? '?' : section.required;
    var completed = section.completed == null ? '?' : section.completed;
    var missing = section.missing == null ? '?' : section.missing;
    var selected = '';
    if (section.selectedLoaded) {
      var selectedValue = section.metric === 'course_count' ? section.selectedCount : section.selectedCredits;
      selected = '｜已选' + (selectedValue == null ? 0 : selectedValue) + (section.metric === 'course_count' ? '门' : '分');
    }
    return '要求' + required + unit + '｜已完成' + completed + unit + selected + '｜还缺' + missing + unit;
  }
  function createMatchBadge(match) {
    var badge = document.createElement('div');
    badge.className = 'szu-academic-match';
    var course = match.course || {};
    var section = match.section;
    var category = section && (section.name || section.path) ? (section.name || section.path) : (course.courseGroupName || '未匹配课组');
    var displayCategory = normalize(category) === '思想政治理论选择性必修' ? '思政' : category;
    var text;
    if (match.kind === 'completed_course') {
      text = course.inCurrentTerm ? '本学期正在修读，无需再次修读' : '你已完成该课程修读，无需再次修读';
      badge.className += ' szu-academic-match-complete';
    } else if (match.kind === 'section_complete') {
      text = '你已完成该板块修读，无需再次修读';
      badge.className += ' szu-academic-match-complete';
    } else {
      text = displayCategory;
      if (section) text += '｜' + sectionProgressText(section);
    }
    badge.textContent = text;
    badge.title = text;
    if (match.kind === 'required') badge.className += ' szu-academic-match-required';
    else if (match.kind === 'candidate') badge.className += ' szu-academic-match-candidate';
    else if (match.kind === 'outside' || course.outsidePlan) badge.className += ' szu-academic-match-outside';
    return badge;
  }
  function escapeHtml(value) {
    return String(value == null ? '' : value).replace(/[&<>\"']/g, function (character) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '\"': '&quot;', "'": '&#39;' }[character];
    });
  }
  function sectionSummaryHtml(result) {
    var sectionOrder = [
      { label: '基本通识课', name: '基本通识课（必修）' },
      { label: '艺术', name: '公共艺术教育' },
      { label: '思政', name: '思想政治理论选择性必修' },
      { label: '拓展通识', name: '其他扩展通识课程' },
      { label: '大类平台课', name: '大类平台课' },
      { label: '专业核心课', name: '专业核心课' },
      { label: '专业选修课', name: '专业选修课' },
      { label: '实践类课程', name: '实践类课程' },
      { label: '创新创业必修', name: '创新创业（必修）' },
      { label: '创新创业选修', name: '创新创业（选修）' }
    ];
    var sections = (result && result.sectionGaps || []).filter(function (section) { return section.isLeaf; });
    var sectionByName = {};
    sections.forEach(function (section) {
      var name = normalize(section.name);
      if (name) sectionByName[name] = section;
    });
    var rows = sectionOrder.map(function (item) {
      var section = sectionByName[normalize(item.name)];
      var isMissing = !section || section.required == null || section.completed == null || section.missing == null;
      var statusClass = isMissing ? ' szu-academic-section-unknown' : (section.computedStatus === '已完成' ? ' szu-academic-section-done' : ' szu-academic-section-gap');
      var unit = section && section.metric === 'course_count' ? '门' : '学分';
      var required = isMissing ? '未获取' : String(section.required) + unit;
      var completed = isMissing ? '未获取' : String(section.completed) + unit;
      var selected = !section || !section.selectedLoaded ? '未获取' : '已选' + (section.metric === 'course_count' ? section.selectedCount : section.selectedCredits) + (section.metric === 'course_count' ? '门' : '分');
      var missing = isMissing ? '未获取' : String(section.missing) + unit;
      var title = section ? (section.path || item.name) : item.name + '：接口未返回对应叶子板块';
      return '<tr class="szu-academic-section' + statusClass + '" title="' + escapeHtml(title) + '">' 
        + '<th scope="row">' + escapeHtml(item.label) + '</th>'
        + '<td>' + escapeHtml(required) + '</td>'
        + '<td>' + escapeHtml(completed) + '</td>'
        + '<td class="szu-academic-section-selected">' + escapeHtml(selected) + '</td>'
        + '<td>' + escapeHtml(missing) + '</td>'
        + '</tr>';
    }).join('');
    return '<table class="szu-academic-summary-table"><thead><tr><th scope="col">学业板块</th><th scope="col">要求</th><th scope="col">已完成</th><th scope="col">已选</th><th scope="col">还缺</th></tr></thead><tbody>' + rows + '</tbody></table>';
  }
  function totalProgressText(total) {
    if (!total) return '';
    var required = total.requiredCredits == null ? '?' : total.requiredCredits;
    var schoolEffective = total.schoolEffectiveCredits == null ? total.effectiveCredits : total.schoolEffectiveCredits;
    var schoolMissing = total.schoolMissingCredits == null ? total.missingCredits : total.schoolMissingCredits;
    var adjustedEffective = total.ruleAdjustedEffectiveCredits;
    var adjustedMissing = total.ruleAdjustedMissingCredits;
    var hasAdjusted = adjustedEffective != null && adjustedMissing != null
      && (String(adjustedEffective) !== String(schoolEffective) || String(adjustedMissing) !== String(schoolMissing));
    if (hasAdjusted) {
      return '总学分：' + escapeHtml(required) + '｜已修学分：' + escapeHtml(adjustedEffective) + '｜剩余学分：' + escapeHtml(adjustedMissing);
    }
    return '总学分：' + escapeHtml(required) + '｜已修学分：' + escapeHtml(schoolEffective == null ? '?' : schoolEffective) + '｜剩余学分：' + escapeHtml(schoolMissing == null ? '?' : schoolMissing);
  }
  function injectSelectionStyles() {
    if (document.getElementById('szu-selection-styles')) return;
    var style = document.createElement('style');
    style.id = 'szu-selection-styles';
    style.textContent = '.cv-list>.cv-head>div.cv-nature,.cv-list>.cv-body>.cv-row>div.cv-nature,.cv-list>.cv-head>div.cv-credit-type-col,.cv-list>.cv-body>.cv-row>div.cv-credit-type-col{display:none!important}.cv-list>.cv-head>div.cv-course,.cv-list>.cv-body>.cv-row>div.cv-course{width:33%!important}.szu-academic-match-list{margin-top:4px;max-width:100%;min-width:0;overflow:hidden}.szu-academic-match{display:block;max-width:100%;box-sizing:border-box;margin-top:3px;padding:3px 6px;border-left:3px solid #607d8b;background:#eef3f5;color:#455a64;font-size:12px;line-height:1.5;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;transition:background .18s ease,color .18s ease,box-shadow .18s ease}.szu-academic-match:hover{box-shadow:0 0 0 1px #90caf955}.szu-academic-match-required{border-left-color:#d32f2f;background:#ffebee;color:#b71c1c}.szu-academic-match-candidate{border-left-color:#1976d2;background:#e3f2fd;color:#0d47a1}.szu-academic-match-outside{border-left-color:#7b1fa2;background:#f3e5f5;color:#4a148c}.szu-academic-match-complete{border-left-color:#2e7d32;background:#e8f5e9;color:#1b5e20}html[data-szu-theme="dark"] .szu-academic-match{background:#263747;color:#dce9f5}html[data-szu-theme="dark"] .szu-academic-match-required{background:#42252b;color:#ffcdd2}html[data-szu-theme="dark"] .szu-academic-match-candidate{background:#193957;color:#bbdefb}html[data-szu-theme="dark"] .szu-academic-match-outside{background:#382748;color:#e1bee7}@media (prefers-color-scheme:dark){html[data-szu-theme="system"] .szu-academic-match{background:#263747;color:#dce9f5}html[data-szu-theme="system"] .szu-academic-match-required{background:#42252b;color:#ffcdd2}html[data-szu-theme="system"] .szu-academic-match-candidate{background:#193957;color:#bbdefb}html[data-szu-theme="system"] .szu-academic-match-outside{background:#382748;color:#e1bee7}}html[data-szu-theme="dark"] .szu-academic-match-complete{background:#1f3b2a;color:#b9f6ca}@media (prefers-color-scheme:dark){html[data-szu-theme="system"] .szu-academic-match-complete{background:#1f3b2a;color:#b9f6ca}}.szu-academic-summary{position:fixed;right:18px;top:18px;z-index:2147483647;width:min(540px,calc(100vw - 36px));max-height:calc(100vh - 36px);overflow:auto;box-sizing:border-box;padding:10px 12px;background:#17202a;color:#fff;border-radius:6px;box-shadow:0 4px 18px #0005;font:13px/1.6 sans-serif;--szu-panel-bg:#17202a;--szu-panel-fg:#fff;--szu-panel-muted:#b0bec5;--szu-panel-border:#3b4d60;--szu-panel-head:#1e3a5f;--szu-panel-hover:#1a2b3d;--szu-panel-accent:#60a5fa;transition:background .2s ease,color .2s ease,box-shadow .2s ease,transform .2s ease,width .2s ease}.szu-academic-summary[data-theme="light"]{--szu-panel-bg:#f8fafc;--szu-panel-fg:#172033;--szu-panel-muted:#475569;--szu-panel-border:#94a3b8;--szu-panel-head:#164e63;--szu-panel-hover:#e2e8f0;--szu-panel-accent:#075985;background:var(--szu-panel-bg);color:var(--szu-panel-fg);box-shadow:0 5px 22px #29435a33}.szu-academic-summary[data-theme="dark"]{background:var(--szu-panel-bg);color:var(--szu-panel-fg)}@media (prefers-color-scheme:light){.szu-academic-summary[data-theme="system"]{--szu-panel-bg:#f8fafc;--szu-panel-fg:#172033;--szu-panel-muted:#475569;--szu-panel-border:#94a3b8;--szu-panel-head:#164e63;--szu-panel-hover:#e2e8f0;--szu-panel-accent:#075985;background:var(--szu-panel-bg);color:var(--szu-panel-fg);box-shadow:0 5px 22px #29435a33}}.szu-academic-summary.is-minimized{width:auto;min-width:126px;max-height:none;padding:7px 9px}.szu-academic-summary strong{color:var(--szu-panel-accent)}.szu-academic-summary-warn{color:#b42318;font-weight:600}.szu-academic-summary-total{margin-top:5px;padding-bottom:7px;border-bottom:1px solid var(--szu-panel-border)}.szu-academic-summary-heading{margin-top:8px;color:var(--szu-panel-accent);font-weight:bold}.szu-academic-summary-head{display:flex;align-items:center;justify-content:space-between;gap:8px;min-height:26px}.szu-academic-summary-head-actions{display:flex;align-items:center;gap:5px}.szu-academic-summary-minimized{display:flex;align-items:center;justify-content:space-between;gap:8px;white-space:nowrap}.szu-academic-summary-minimize,.szu-academic-summary-restore{width:24px;height:24px;padding:0;border:1px solid var(--szu-panel-border);border-radius:4px;background:transparent;color:var(--szu-panel-fg);font-size:18px;line-height:20px;cursor:pointer;transition:background .18s ease,border-color .18s ease,transform .18s ease}.szu-academic-summary-minimize:hover,.szu-academic-summary-restore:hover{background:var(--szu-panel-head);border-color:var(--szu-panel-accent);transform:scale(1.06)}.szu-academic-theme-controls{display:flex;gap:2px;padding:2px;border:1px solid var(--szu-panel-border);border-radius:5px;background:var(--szu-panel-head)}.szu-academic-theme-button{padding:2px 5px;border:0;border-radius:3px;background:transparent;color:#dbeafe;font:11px/1.4 sans-serif;cursor:pointer;transition:background .18s ease,color .18s ease,transform .18s ease}.szu-academic-theme-button:hover{color:var(--szu-panel-fg);transform:translateY(-1px)}.szu-academic-theme-button.is-active{background:var(--szu-panel-accent);color:#fff}.szu-academic-summary-table{width:100%;margin-top:6px;border-collapse:collapse;table-layout:fixed;font-size:11px}.szu-academic-summary-table th,.szu-academic-summary-table td{padding:5px 4px;border-bottom:1px solid var(--szu-panel-border);vertical-align:middle;overflow-wrap:anywhere;word-break:break-word}.szu-academic-summary-table thead th{color:#fff;background:var(--szu-panel-head);font-weight:700;text-align:center}.szu-academic-summary-table tbody tr{transition:background .18s ease}.szu-academic-summary-table tbody tr:hover{background:var(--szu-panel-hover)}.szu-academic-summary-table tbody th{width:32%;font-weight:700;text-align:left}.szu-academic-summary-table tbody td{width:17%;text-align:center;white-space:nowrap;font-weight:600}.szu-academic-summary-table .szu-academic-section-selected{font-weight:700;color:var(--szu-panel-accent)}.szu-academic-section-done th,.szu-academic-section-done td{color:#86efac}.szu-academic-section-gap th,.szu-academic-section-gap td{color:#fbbf24}.szu-academic-section-unknown th,.szu-academic-section-unknown td{color:var(--szu-panel-muted)}.szu-academic-summary[data-theme="light"] .szu-academic-section-done th,.szu-academic-summary[data-theme="light"] .szu-academic-section-done td{color:#166534;background:#f0fdf4}.szu-academic-summary[data-theme="light"] .szu-academic-section-gap th,.szu-academic-summary[data-theme="light"] .szu-academic-section-gap td{color:#92400e;background:#fffbeb}.szu-academic-summary[data-theme="light"] .szu-academic-section-unknown th,.szu-academic-summary[data-theme="light"] .szu-academic-section-unknown td{color:#334155;background:#f8fafc}@media (prefers-color-scheme:light){.szu-academic-summary[data-theme="system"] .szu-academic-section-done th,.szu-academic-summary[data-theme="system"] .szu-academic-section-done td{color:#166534;background:#f0fdf4}.szu-academic-summary[data-theme="system"] .szu-academic-section-gap th,.szu-academic-summary[data-theme="system"] .szu-academic-section-gap td{color:#92400e;background:#fffbeb}.szu-academic-summary[data-theme="system"] .szu-academic-section-unknown th,.szu-academic-summary[data-theme="system"] .szu-academic-section-unknown td{color:#334155;background:#f8fafc}@media (max-width:480px){.szu-academic-summary{right:10px;top:10px;width:calc(100vw - 20px);max-height:calc(100vh - 20px);padding:8px 9px}.szu-academic-summary-table{font-size:10px}.szu-academic-summary-table th,.szu-academic-summary-table td{padding:4px 2px}.szu-academic-summary-table tbody th{width:31%}.szu-academic-summary-table tbody td{width:17.25%}}}.szu-academic-fetch-button{display:block;margin:7px 0;padding:5px 8px;border:1px solid var(--szu-panel-head);border-radius:4px;background:var(--szu-panel-head);color:#fff;cursor:pointer;transition:background .18s ease,transform .18s ease,opacity .18s ease}.szu-academic-fetch-button:hover:not(:disabled){transform:translateY(-1px);background:var(--szu-panel-accent);color:#fff}.szu-academic-fetch-button:active:not(:disabled){transform:translateY(0)}.szu-academic-fetch-button:disabled{opacity:.65;cursor:wait}.szu-academic-fetch-status{margin:5px 0;color:#b42318;font-size:12px}.szu-academic-fetch-success{color:#166534}.szu-academic-fetch-error{color:#b42318}.szu-academic-fetch-success{color:#b7e4c7}.szu-academic-fetch-error{color:#ff9e9e}';
    style.textContent += `
body>.main:has(> :is(#cvPublicCourse,#cvMoocCourse).cv-active:not(.cv-block-hide)){width:calc(100% - 56px)!important;max-width:none!important;min-width:0!important;margin-left:0!important;margin-right:56px!important;box-sizing:border-box}
:is(#cvPublicCourse,#cvMoocCourse) .cv-list{width:100%;overflow-x:auto}
:is(#cvPublicCourse,#cvMoocCourse) .cv-list>.cv-head,:is(#cvPublicCourse,#cvMoocCourse) .cv-list>.cv-body>.cv-row{display:grid!important;grid-template-columns:130px 100px minmax(240px,0.85fr) 90px minmax(320px,1.1fr) 60px 70px 60px 45px 72px;min-width:1320px;align-items:start}
:is(#cvPublicCourse,#cvMoocCourse) .cv-list>.cv-head>div,:is(#cvPublicCourse,#cvMoocCourse) .cv-list>.cv-body>.cv-row>div{width:auto!important;min-width:0;box-sizing:border-box;float:none!important;overflow-wrap:anywhere}
:is(#cvPublicCourse,#cvMoocCourse) .cv-list>.cv-head>div:is(.cv-type-col,.cv-wl-col,.cv-remote-col),:is(#cvPublicCourse,#cvMoocCourse) .cv-list>.cv-body>.cv-row>div:is(.cv-type-col,.cv-wl-col,.cv-remote-col){display:none!important}
:is(#cvPublicCourse,#cvMoocCourse) .cv-title-col .szu-academic-match{white-space:normal;overflow-wrap:anywhere}
:is(#cvPublicCourse,#cvMoocCourse) .cv-list>.cv-body>.cv-row>.cv-time-col,:is(#cvPublicCourse,#cvMoocCourse) .cv-time-col span{white-space:pre-wrap!important;max-width:100%!important;height:auto!important;max-height:none!important;overflow:visible!important;text-overflow:clip!important;overflow-wrap:anywhere;line-clamp:unset;-webkit-line-clamp:unset}
:is(#cvPublicCourse,#cvMoocCourse) .cv-list>.cv-body>.cv-row>.cv-time-col{white-space:normal!important}
:is(#cvPublicCourse,#cvMoocCourse) .cv-time-col span{display:inline!important;width:auto!important}
#szu-academic-selection-summary{--panel-bg:#fff;--panel-soft:#f5f5f5;--panel-ink:#202124;--panel-muted:#67696e;--panel-line:#e5e5e7;--panel-accent:#2563eb;--panel-good:#16805d;position:fixed;top:18px;right:18px;width:510px;max-width:calc(100vw - 24px);max-height:calc(100dvh - 36px);overflow:auto;box-sizing:border-box;padding:18px;background:var(--panel-bg)!important;color:var(--panel-ink)!important;border:1px solid var(--panel-line);border-radius:8px;box-shadow:0 12px 40px #00000018,0 2px 8px #00000008;font:13px/1.6 -apple-system,BlinkMacSystemFont,"Segoe UI","Microsoft YaHei",sans-serif;letter-spacing:0;color-scheme:light}
#szu-academic-selection-summary[data-theme="dark"]{--panel-bg:#202022;--panel-soft:#2b2b2e;--panel-ink:#ededee;--panel-muted:#a8a8af;--panel-line:#3b3b40;--panel-accent:#90b4ff;--panel-good:#78d8b1;color-scheme:dark}
@media(prefers-color-scheme:dark){#szu-academic-selection-summary[data-theme="system"]{--panel-bg:#202022;--panel-soft:#2b2b2e;--panel-ink:#ededee;--panel-muted:#a8a8af;--panel-line:#3b3b40;--panel-accent:#90b4ff;--panel-good:#78d8b1;color-scheme:dark}}
#szu-academic-selection-summary *{box-sizing:border-box;letter-spacing:0}
#szu-academic-selection-summary .szu-academic-summary-head{display:flex;align-items:center;justify-content:space-between;gap:12px;margin:0 0 16px}
#szu-academic-selection-summary strong{color:var(--panel-ink);font-size:15px;font-weight:650}
#szu-academic-selection-summary .szu-academic-summary-head-actions{display:flex;align-items:center;gap:8px}
#szu-academic-selection-summary .szu-academic-theme-controls{display:flex;gap:2px;padding:3px;border:0;border-radius:6px;background:var(--panel-soft)}
#szu-academic-selection-summary button{font:inherit;cursor:pointer;box-shadow:none;transition:background .15s,color .15s,transform .15s}
#szu-academic-selection-summary .szu-academic-theme-button,#szu-academic-selection-summary .szu-academic-summary-minimize,#szu-academic-selection-summary .szu-academic-summary-restore{display:inline-flex;align-items:center;justify-content:center;flex-shrink:0;width:30px;height:30px;padding:0;border:0;border-radius:4px;background:transparent;color:var(--panel-muted)}
#szu-academic-selection-summary .szu-academic-theme-button.is-active{background:var(--panel-bg);color:var(--panel-ink);box-shadow:0 1px 3px #00000018}
#szu-academic-selection-summary button:hover{background:var(--panel-soft);color:var(--panel-accent)}
#szu-academic-selection-summary button:active{transform:scale(.96)}
#szu-academic-selection-summary button:focus-visible{outline:2px solid var(--panel-accent);outline-offset:3px}
#szu-academic-selection-summary .szu-academic-fetch-button{display:inline-flex;align-items:center;justify-content:center;gap:7px;height:34px;padding:0 11px;margin:0 8px 12px 0;border:1px solid var(--panel-line);border-radius:6px;background:var(--panel-bg);color:var(--panel-ink);font-size:12px;font-weight:550}
#szu-academic-selection-summary .szu-academic-query-link{display:inline-flex;align-items:center;justify-content:center;height:34px;padding:0 11px;margin:0 8px 12px 0;border:1px solid var(--panel-line);border-radius:6px;background:var(--panel-bg);color:var(--panel-ink);font-size:12px;font-weight:550;text-decoration:none;vertical-align:top;transition:background .15s,color .15s}
#szu-academic-selection-summary .szu-academic-query-link:hover{background:var(--panel-soft);color:var(--panel-accent);text-decoration:none}
#szu-academic-selection-summary .szu-academic-query-link:focus-visible{outline:2px solid var(--panel-accent);outline-offset:3px}
#szu-academic-selection-summary .szu-academic-fetch-button:disabled{cursor:wait;opacity:.65}
#szu-academic-selection-summary .szu-academic-fetch-button:disabled svg{animation:szu-panel-spin 1.2s linear infinite}
#szu-academic-selection-summary .szu-academic-fetch-status{font-size:12px;line-height:1.6;margin:0 0 12px;color:var(--panel-muted);overflow-wrap:anywhere}
#szu-academic-selection-summary .szu-academic-fetch-success{display:inline;color:var(--panel-good)}
#szu-academic-selection-summary .szu-academic-fetch-error{color:#dd5967}
#szu-academic-selection-summary .szu-academic-summary-total{margin:10px 0 16px;padding:10px 0;border-top:1px solid var(--panel-line);border-bottom:1px solid var(--panel-line);font-size:12px;line-height:1.9;color:var(--panel-muted);overflow-wrap:anywhere}
#szu-academic-selection-summary .szu-academic-summary-heading{margin:0 0 8px;padding:0;border:0;color:var(--panel-muted);font-size:11px;font-weight:500}
#szu-academic-selection-summary .szu-academic-summary-table{width:100%;table-layout:fixed;border-collapse:collapse;font-size:12px;font-variant-numeric:tabular-nums}
#szu-academic-selection-summary .szu-academic-summary-table th,#szu-academic-selection-summary .szu-academic-summary-table td{padding:9px 5px;border:0;border-bottom:1px solid var(--panel-line);background:transparent;color:var(--panel-ink);text-align:right;font-weight:400;white-space:normal;overflow-wrap:anywhere;line-height:1.5}
#szu-academic-selection-summary .szu-academic-summary-table thead th{background:var(--panel-soft);color:var(--panel-muted);font-size:11px;font-weight:500}
#szu-academic-selection-summary .szu-academic-summary-table th:first-child{width:28%;text-align:left;padding-left:8px}
#szu-academic-selection-summary .szu-academic-summary-table tr{background:transparent;color:var(--panel-ink)}
#szu-academic-selection-summary .szu-academic-summary-table tbody tr:hover{background:var(--panel-soft)}
#szu-academic-selection-summary .szu-academic-section-done td:last-child{color:var(--panel-good)}
#szu-academic-selection-summary .szu-academic-section-gap td:last-child{color:var(--panel-accent);font-weight:600}
#szu-academic-selection-summary .szu-academic-section-unknown td{color:var(--panel-muted)}
#szu-academic-selection-summary .szu-academic-summary-table tbody tr:last-child>*{border-bottom:0}
#szu-academic-selection-summary.is-minimized{width:184px;padding:9px 12px}
#szu-academic-selection-summary .szu-academic-summary-minimized{display:flex;align-items:center;justify-content:space-between;gap:12px}
#szu-academic-selection-summary .szu-panel-icon{display:block;flex-shrink:0}
#szu-academic-selection-summary .szu-academic-github-link{display:inline-flex;align-items:center;justify-content:center;flex-shrink:0;width:30px;height:30px;border-radius:4px;color:var(--panel-muted);text-decoration:none;transition:background .15s,color .15s}
#szu-academic-selection-summary .szu-academic-github-link:hover{background:var(--panel-soft);color:var(--panel-ink)}
#szu-academic-selection-summary .szu-academic-github-link:focus-visible{outline:2px solid var(--panel-accent);outline-offset:3px}
@media(max-width:380px){#szu-academic-selection-summary .szu-academic-summary-head{flex-wrap:wrap}}
@keyframes szu-panel-spin{to{transform:rotate(360deg)}}
@media(max-width:480px){#szu-academic-selection-summary{right:12px;top:12px;padding:12px;max-height:calc(100dvh - 24px)}#szu-academic-selection-summary .szu-academic-summary-table th,#szu-academic-selection-summary .szu-academic-summary-table td{padding:8px 3px;font-size:11px}}
@media(prefers-reduced-motion:reduce){#szu-academic-selection-summary button{transition:none}#szu-academic-selection-summary .szu-academic-fetch-button:disabled svg{animation:none}}
`;
    document.head.appendChild(style);
  }
  function selectionFetchStateHtml() {
    var detail = selectionFetchState.detail || {};
    var message = detail.message || '';
    if (selectionFetchState.status === 'success' && detail.planName) {
      message = '已同步 · ' + (detail.courseCount || 0) + '门课程'
        + (detail.currentTermCount ? '（已排除本学期在修' + detail.currentTermCount + '门）' : '');
    }
    var hint = selectionFetchState.status === 'error' ? (detail.hint || '') : '';
    if (!message && !hint) return '';
    var className = selectionFetchState.status === 'success' ? 'szu-academic-fetch-status szu-academic-fetch-success' : (selectionFetchState.status === 'error' ? 'szu-academic-fetch-status szu-academic-fetch-error' : 'szu-academic-fetch-status');
    return '<div class="' + className + '">' + escapeHtml(message) + (hint ? '<br>' + escapeHtml(hint) : '') + '</div>';
  }
  function installSelectionPanel(result) {
    loadSelectionUiState();
    var panel = document.getElementById('szu-academic-selection-summary');
    if (!panel) {
      panel = document.createElement('div');
      panel.id = 'szu-academic-selection-summary';
      document.body.appendChild(panel);
    }
    panel.className = 'szu-academic-summary' + (selectionUiState.minimized ? ' is-minimized' : '');
    panel.setAttribute('data-theme', selectionUiState.theme);
    if (document.documentElement) document.documentElement.setAttribute('data-szu-theme', selectionUiState.theme);
    var isBusy = selectionFetchState.status === 'loading' || selectionFetchState.status === 'waiting_permission';
    var buttonText = selectionFetchState.status === 'waiting_permission' ? '等待授权' : (isBusy ? '更新中' : '更新数据');
    var html;
    if (selectionUiState.minimized) {
      html = '<div class="szu-academic-summary-minimized"><strong>SZU选课助手</strong><button type="button" id="szu-academic-restore" class="szu-academic-summary-restore" title="展开学业完成匹配面板" aria-label="展开">' + panelIcon('restore') + '</button></div>';
    } else {
      var button = '<button id="szu-academic-fetch-button" class="szu-academic-fetch-button"' + (isBusy ? ' disabled' : '') + '>' + panelIcon('refresh') + '<span>' + buttonText + '</span></button>';
      button += '<a class="szu-academic-query-link" href="https://ehall.szu.edu.cn/jwapp/sys/xywccx/*default/index.do#/xywccx" target="_blank" rel="noopener noreferrer" title="在新标签页打开学业完成查询">学业完成查询</a>';
      var header = '<div class="szu-academic-summary-head"><strong>SZU选课助手</strong><div class="szu-academic-summary-head-actions"><a class="szu-academic-github-link" href="https://github.com/Liunian06/szu-courses-helper" target="_blank" rel="noopener noreferrer" title="在新标签页打开GitHub项目仓库" aria-label="GitHub项目仓库">' + panelIcon('github') + '</a>' + selectionThemeControlsHtml() + '<button type="button" id="szu-academic-minimize" class="szu-academic-summary-minimize" title="最小化面板" aria-label="最小化">' + panelIcon('minimize') + '</button></div></div>';
      if (!result || !result.total) {
        html = header + button + selectionFetchStateHtml() + '<div class="szu-academic-summary-warn">未找到学业快照，请点击上方按钮直接从学业完成接口获取。</div>';
      } else {
        var total = result.total;
        html = header + button + selectionFetchStateHtml()
          + '<div>培养方案：' + escapeHtml(result.plan || total.planName || '未确认') + '</div>'
          + '<div class="szu-academic-summary-total">' + totalProgressText(total) + '</div>'
          + '<div class="szu-academic-summary-heading">各板块要求与缺口</div>'
          + sectionSummaryHtml(result);
      }
    }
    // Compare source markup: the browser normalizes inline SVG when serializing innerHTML.
    if (panel.__szuRenderedHtml !== html) {
      panel.innerHTML = html;
      panel.__szuRenderedHtml = html;
    }
    var fetchButton = panel.querySelector('#szu-academic-fetch-button');
    if (fetchButton) fetchButton.onclick = fetchAcademicFromSelectionPage;
    var minimizeButton = panel.querySelector('#szu-academic-minimize');
    if (minimizeButton) minimizeButton.onclick = function () {
      selectionUiState.minimized = true;
      saveSelectionUiState();
      installSelectionPanel(result);
    };
    var restoreButton = panel.querySelector('#szu-academic-restore');
    if (restoreButton) restoreButton.onclick = function () {
      selectionUiState.minimized = false;
      saveSelectionUiState();
      installSelectionPanel(result);
    };
    panel.querySelectorAll('[data-szu-theme]').forEach(function (themeButton) {
      themeButton.onclick = function () {
        selectionUiState.theme = themeButton.getAttribute('data-szu-theme');
        saveSelectionUiState();
        installSelectionPanel(result);
      };
    });
  }
  function annotateSelectionRows(result) {
    document.querySelectorAll('#cvPublicCourse .cv-time-col span[title], #cvMoocCourse .cv-time-col span[title]').forEach(function (node) {
      var fullText = node.getAttribute('title');
      if (fullText && node.textContent !== fullText) node.textContent = fullText;
    });
    if (!isValidAcademicResult(result)) {
      document.querySelectorAll('.szu-academic-match-list').forEach(function (node) { node.remove(); });
      return;
    }
    var index = buildAcademicIndex(result);
    document.querySelectorAll('.cv-row').forEach(function (row) {
      if (!row.getAttribute('coursenumber') && !row.querySelector('.cv-detail[data-num], .cv-choice[number]')) return;
      var old = row.querySelector('.szu-academic-match-list');
      var matches = findAcademicMatches(index, row);
      var target = row.querySelector('.cv-course, .cv-title-col, .cv-school-title-col');
      if (!target) target = row;
      var list = document.createElement('div');
      list.className = 'szu-academic-match-list';
      matches.forEach(function (match) { list.appendChild(createMatchBadge(match)); });
      var signature = matches.map(function (match) {
        var badge = createMatchBadge(match);
        return badge.className + '|' + badge.textContent;
      }).join('\n');
      if (old && old.getAttribute('data-signature') === signature) return;
      list.setAttribute('data-signature', signature);
      if (old) old.remove();
      target.appendChild(list);
    });
  }
  function startSelectionPage() {
    var result = loadAcademicResult();
    var observer = null;
    function refresh() {
      // Rendering annotations must not schedule another observation-driven render.
      if (observer) observer.disconnect();
      try {
        rememberPhysicalSelectionRows();
        var loadedResult = loadAcademicResult();
        var academicResult = isValidAcademicResult(loadedResult)
          ? loadedResult
          : (isValidAcademicResult(state.lastResult) ? state.lastResult : loadedResult);
        if (isValidAcademicResult(academicResult)) state.lastResult = academicResult;
        var selectedSnapshot = collectSelectedCourses();
        result = enrichWithSelectedCourses(academicResult, selectedSnapshot);
        state.selectedCourses = selectedSnapshot.courses;
        state.selectedLoaded = selectedSnapshot.loaded;
        annotateSelectionRows(result);
        installSelectionPanel(result);
      } finally {
        if (observer) observer.observe(document.body, { childList: true, subtree: true });
      }
    }
    state.selectionRefresh = refresh;
    function startObserver() {
      injectSelectionStyles();
      refresh();
      var refreshQueued = false;
      observer = new MutationObserver(function (records) {
        var externalChange = records.some(function (record) {
          var target = record.target.nodeType === 1 ? record.target : record.target.parentElement;
          return !target || !target.closest('#szu-academic-selection-summary, .szu-academic-match-list');
        });
        if (!externalChange || refreshQueued) return;
        refreshQueued = true;
        setTimeout(function () { refreshQueued = false; refresh(); }, 50);
      });
      observer.observe(document.body, { childList: true, subtree: true });
      document.addEventListener('click', function (event) {
        var target = event.target && event.target.closest ? event.target.closest('[type="grablessons"], .cv-choice-icon, .withdrew') : null;
        if (!target) return;
        setTimeout(fetchSelectedCourses, target.classList.contains('withdrew') ? 1200 : 100);
      }, true);
      setTimeout(fetchSelectedCourses, 100);
      setTimeout(fetchSelectedCourses, 1200);
      setTimeout(refresh, 500);
      setTimeout(refresh, 1500);
      setTimeout(refresh, 4000);
      setTimeout(function () {
        if (!loadAcademicResult() && selectionFetchState.status === 'idle') fetchAcademicFromSelectionPage();
      }, 800);
    }
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', startObserver); else startObserver();
  }
  function installPanel() {
    if (!document.body || document.getElementById('szu-helper-panel')) return;
    var panel = document.createElement('div');
    panel.id = 'szu-helper-panel';
    panel.style.cssText = 'position:fixed;right:18px;bottom:18px;z-index:2147483647;background:#17202a;color:#fff;padding:12px;border-radius:8px;font:13px sans-serif;box-shadow:0 4px 18px #0005';
    panel.innerHTML = '<b>SZU学业数据</b><div id="szu-helper-status" style="margin:8px 0;max-width:360px">等待精确采集</div><button id="szu-helper-courses">精确采集课程</button> <button id="szu-helper-refresh">清空并刷新</button> <button id="szu-helper-json">导出JSON</button> <button id="szu-helper-csv">导出CSV</button> <button id="szu-helper-diagnostic">导出诊断</button>';
    document.body.appendChild(panel);
    var status = panel.querySelector('#szu-helper-status');
    function refresh() {
      state.lastResult = collect();
      saveAcademicResult(state.lastResult);
      state.courses = state.lastResult.courses;
      state.capturedResponses = state.lastResult.capture.responseCount;
      var counts = state.lastResult.capture.datasetCounts || {};
      var termApplied = state.lastResult.currentTerm ? state.lastResult.currentTerm.appliedCount : 0;
      status.textContent = '已识别' + state.courses.length + '门课程；完成判定' + (counts.cxscfakzkc || 0) + '条，成绩' + (counts.xscjcxtjgl || 0) + '条，培养方案' + (counts.pyfakzkccx || 0) + '条' + (termApplied ? '，本学期在修' + termApplied + '门' : '');
    }
    panel.querySelector('#szu-helper-courses').onclick = function () {
      status.textContent = '正在请求学业完成、课程组、培养方案课程和成绩接口';
      window.postMessage({ source: 'szu-course-helper-control', command: 'collect-exact' }, '*');
      setTimeout(refresh, 2500);
      setTimeout(refresh, 6000);
      setTimeout(refresh, 12000);
    };
    panel.querySelector('#szu-helper-refresh').onclick = function () { sessionStorage.setItem('szu-helper-recapture', '1'); location.reload(); };
    panel.querySelector('#szu-helper-json').onclick = function () { refresh(); if (!state.lastResult.courses.length) { status.textContent = '未识别课程，已阻止空JSON'; alert('当前页面没有识别到课程记录。请先点击“精确采集课程”，等待完成判定、成绩和培养方案计数出现后再导出；若仍为0，请导出诊断文件。'); return; } download('szu-academic-progress.json', JSON.stringify(state.lastResult, null, 2), 'application/json'); };
    panel.querySelector('#szu-helper-csv').onclick = function () { refresh(); if (!state.lastResult.courses.length) { status.textContent = '未识别课程，已阻止空CSV'; alert('当前页面没有识别到课程记录，已阻止导出空CSV。'); return; } download('szu-academic-courses.csv', csv(state.lastResult), 'text/csv;charset=utf-8'); };
    panel.querySelector('#szu-helper-diagnostic').onclick = function () { refresh(); download('szu-academic-capture-diagnostic.json', JSON.stringify({ capture: state.lastResult.capture, rawText: state.lastResult.rawText }, null, 2), 'application/json'); };
    setTimeout(refresh, 1500);
    setTimeout(refresh, 4000);
  }
  function start() {
    if (/\/(?:grablessons|curriculavariable)\.do$/.test(location.pathname)) startSelectionPage();
    else if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', installPanel); else installPanel();
  }
  start();
})();
