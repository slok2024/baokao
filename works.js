export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    const action = url.searchParams.get('action');

    // ==========================================
    // 1. 路由拦截：后端 API 接口逻辑
    // ==========================================
    
    // 接口 1: 获取可用年份列表
    if (action === 'years') {
      try {
        const { results } = await env.DB.prepare(
          "SELECT name FROM sqlite_master WHERE type='table' AND name LIKE 't_%'"
        ).all();
        
        let years = results
          .map(r => r.name.replace('t_', ''))
          .filter(y => /^\d+$/.test(y))
          .map(Number)
          .sort((a, b) => b - a); // 降序排列

        if(years.length === 0) {
          years = [2025, 2024, 2023, 2022, 2021, 2020]; 
        }

        return new Response(JSON.stringify({ success: true, years }), {
          headers: { 'Content-Type': 'application/json;charset=UTF-8' }
        });
      } catch (e) {
        return new Response(JSON.stringify({ success: false, error: e.message }), { status: 500 });
      }
    }

    // 接口 2: 跨维度多校智能检索 (POST) -> 【🔥已深度优化多词联查与复合索引】
    if (action === 'search' && request.method === 'POST') {
      try {
        const body = await request.json();
        const { year, minRank, maxRank, schoolKw, majorKw } = body;
        
        const tableName = `t_${year}`; 
        
        // 【优化点 1】：去掉了 CAST(最低位次 AS INTEGER)，直接利用 Python 处理好的 INTEGER 类型，完美触发复合索引
        let query = `SELECT 院校代号, 院校名称, 专业代号, 专业名称, 计划数, 最低位次 
                     FROM \`${tableName}\` 
                     WHERE 最低位次 BETWEEN ? AND ?`;
        const params = [Number(minRank), Number(maxRank)];

        // 【优化点 2】：利用正则切分支持 [空格/英文逗号/中文逗号/英文分号/中文分号] 隔开的多个关键词
        const splitKeywords = (kwString) => {
          if (!kwString) return [];
          return kwString.split(/[,;，；\s]+/).map(s => s.trim()).filter(s => s.length > 0);
        };

        const schoolKeywords = splitKeywords(schoolKw);
        const majorKeywords = splitKeywords(majorKw);

        // 动态构建学校多词 LIKE 逻辑
        if (schoolKeywords.length > 0) {
          const schoolClauses = [];
          schoolKeywords.forEach(kw => {
            schoolClauses.push("(院校名称 LIKE ? OR 院校代号 LIKE ?)");
            params.push(`%${kw}%`, `%${kw}%`);
          });
          query += ` AND ( ${schoolClauses.join(" OR ")} )`;
        }

        // 动态构建专业多词 LIKE 逻辑
        if (majorKeywords.length > 0) {
          const majorClauses = [];
          majorKeywords.forEach(kw => {
            majorClauses.push("(专业名称 LIKE ? OR 专业代号 LIKE ?)");
            params.push(`%${kw}%`, `%${kw}%`);
          });
          query += ` AND ( ${majorClauses.join(" OR ")} )`;
        }

        // 【优化点 3】：去除排序中的 CAST，最大化利用索引的天然排序特性
        query += " ORDER BY 最低位次 ASC LIMIT 1000";

        const { results } = await env.DB.prepare(query).bind(...params).all();

        return new Response(JSON.stringify({ success: true, results }), {
          headers: { 'Content-Type': 'application/json;charset=UTF-8' }
        });
      } catch (e) {
        return new Response(JSON.stringify({ success: false, results: [], error: e.message }), { status: 500 });
      }
    }

    // 接口 3: 多维走势对比大看板 (POST)
    if (action === 'compare' && request.method === 'POST') {
      try {
        const body = await request.json();
        const { school, major, years } = body;
        
        let historyData = [];
        
        for (let year of years) {
          try {
            const tableName = `t_${year}`;
            const row = await env.DB.prepare(
              `SELECT 计划数, 最低位次 FROM \`${tableName}\` WHERE 院校名称 = ? AND 专业名称 = ? LIMIT 1`
            ).bind(school, major).first();
            
            historyData.push({
              year: year,
              rank: row ? Number(row.最低位次) : null,
              plan: row ? Number(row.计划数) : 0
            });
          } catch(err) {
            historyData.push({ year: year, rank: null, plan: 0 });
          }
        }

        return new Response(JSON.stringify({ success: true, historyData }), {
          headers: { 'Content-Type': 'application/json;charset=UTF-8' }
        });
      } catch (e) {
        return new Response(JSON.stringify({ success: false, error: e.message }), { status: 500 });
      }
    }

    // 接口 4: 全量拉取用于专业增减分析
    if (action === 'diff' && request.method === 'POST') {
      try {
        const body = await request.json();
        const { year } = body;
        const tableName = `t_${year}`;
        const { results } = await env.DB.prepare(
          `SELECT 院校名称, 专业名称, 计划数, 院校代号, 专业代号 FROM \`${tableName}\``
        ).all();
        return new Response(JSON.stringify({ success: true, results }), {
          headers: { 'Content-Type': 'application/json;charset=UTF-8' }
        });
      } catch (e) {
        return new Response(JSON.stringify({ success: false, error: e.message }), { status: 500 });
      }
    }

    // ==========================================
    // 2. 默认路由：直接吐出前端完整的 HTML 界面
    // ==========================================
    return new Response(htmlContent, {
      headers: { 'Content-Type': 'text/html;charset=UTF-8' }
    });
  }
};

// ==========================================
// 前端 UI 资源定义 (保持原本优雅的前端 UI 并提示用户支持多词检索)
// ==========================================
const htmlContent = `
<!DOCTYPE html>
<html lang="zh-CN">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>山东省志愿投档数据分析、检索与预测系统</title>
    <link href="https://cdn.jsdelivr.net/npm/bootstrap@5.3.0/dist/css/bootstrap.min.css" rel="stylesheet">
    <script src="https://cdn.jsdelivr.net/npm/echarts@5.4.3/dist/echarts.min.js"></script>
    <script src="https://cdn.jsdelivr.net/npm/xlsx@0.18.5/dist/xlsx.full.min.js"></script>
    <style>
        body { font-family: 'Microsoft YaHei', -apple-system, sans-serif; background-color: #f8f9fa; padding: 15px; }
        .nav-tabs .nav-link { font-weight: bold; color: #495057; padding: 8px 16px; }
        .tab-content { background: white; padding: 15px; border: 1px solid #dee2e6; border-top: none; border-radius: 0 0 5px 5px; min-height: 500px; }
        .table-container { max-height: 680px; overflow-y: auto; }
        .chart-box { width: 100%; height: 350px; margin-bottom: 20px; }
        .compact-form label { font-size: 13px; font-weight: bold; margin-bottom: 3px; }
        .compact-form .form-control, .compact-form .form-select { font-size: 13px; padding: 5px 8px; }
        .collapse-panel { transition: all 0.25s ease-out; overflow: hidden; }
        .toggle-panel-btn { font-size: 12px; padding: 2px 10px; border-top: none; border-radius: 0 0 5px 5px; }
        .tr-selected { background-color: #e2f0d9 !important; }
    </style>
</head>
<body>

<div class="container-fluid">
    <h4 class="mb-3 text-center text-primary fw-bold">山东省志愿投档数据分析、检索与预测系统</h4>
    
    <!-- 状态栏 -->
    <div class="card border-primary mb-3 shadow-sm">
        <div class="card-body py-2 px-3">
            <div class="row align-items-center g-2">
                <div class="col-md-3 fw-bold text-primary" style="font-size: 14px;">🌐 云端 Workers 运行状态：</div>
                <div class="col-md-9">
                    <span id="db-status" class="badge bg-warning text-dark fs-6 p-2 w-100 text-center" style="font-size: 13px !important; padding: 6px !important;">正在连接云端 Workers 内核及 D1 数据库...</span>
                </div>
            </div>
        </div>
    </div>

    <!-- 标签页导航 -->
    <ul class="nav nav-tabs" id="myTab" role="tablist">
        <li class="nav-item"><button class="nav-link active" id="search-tab" data-bs-toggle="tab" data-bs-target="#search-panel">🔍 依据位次跨年智能选校</button></li>
        <li class="nav-item"><button class="nav-link" id="compare-tab" data-bs-toggle="tab" data-bs-target="#compare-panel">📊 历年数据多维对比</button></li>
        <li class="nav-item"><button class="nav-link" id="diff-tab" data-bs-toggle="tab" data-bs-target="#diff-panel">🔄 招生计划与专业增减分析</button></li>
        <li class="nav-item"><button class="nav-link" id="draft-tab" data-bs-toggle="tab" data-bs-target="#draft-panel">📋 我的志愿草稿箱</button></li>
    </ul>

    <!-- 标签页内容 -->
    <div class="tab-content shadow-sm" id="myTabContent">
        
        <!-- Tab 1: 智能选校 -->
        <div class="tab-pane fade show active" id="search-panel">
            <div class="position-relative bg-light rounded mb-2 border shadow-sm">
                <div id="search-filter-area" class="collapse-panel p-2">
                    <div class="row g-2 compact-form">
                        <div class="col-12 border-bottom pb-2 mb-1">
                            <label class="form-label text-secondary me-2">选择检索年度 (可多选)：</label>
                            <div id="year-checkboxes" class="d-inline-flex flex-wrap gap-3 align-items-center">
                                <span class="text-muted small">正在同步可用年份...</span>
                            </div>
                        </div>

                        <div class="row g-2 compact-form m-0 p-0">
                            <div class="col-md-3">
                                <label class="form-label">你的当前位次</label>
                                <input type="number" id="txt-rank" class="form-control" placeholder="如: 40127">
                            </div>
                            <div class="col-md-1.5" style="width: 12.5%;">
                                <label class="form-label">冲 ↑ (位次浮动)</label>
                                <input type="number" id="txt-range-up" class="form-control" value="3000">
                            </div>
                            <div class="col-md-1.5" style="width: 12.5%;">
                                <label class="form-label">保 ↓ (位次浮动)</label>
                                <input type="number" id="txt-range-down" class="form-control" value="5000">
                            </div>
                            <div class="col-md-3" style="width: 25%;">
                                <label class="form-label">院校名称/代号 (多词用空格/逗号隔开)</label>
                                <input type="text" id="txt-school" class="form-control" placeholder="例如: 山东大学 电子海大 10422">
                            </div>
                            <div class="col-md-3" style="width: 25%;">
                                <label class="form-label">专业名称/代号 (多词用空格/逗号隔开)</label>
                                <input type="text" id="txt-major" class="form-control" placeholder="例如: 计算机 软件 自动化">
                            </div>

                            <div class="col-12 mt-2">
                                <div class="row g-2">
                                    <div class="col-md-4">
                                        <label class="form-label">院校省份</label>
                                        <select id="sel-provinces" class="form-select"><option value="全部">全部省份</option></select>
                                    </div>
                                    <div class="col-md-4">
                                        <label class="form-label">院校层次评估</label>
                                        <select id="sel-levels" class="form-select">
                                            <option value="全部">全部层次</option>
                                            <option value="985">985</option>
                                            <option value="211">211</option>
                                            <option value="双一流">双一流</option>
                                            <option value="普通本科">普通本科</option>
                                            <option value="专科">专科</option>
                                        </select>
                                    </div>
                                    <div class="col-md-4">
                                        <label class="form-label">办学性质</label>
                                        <select id="sel-natures" class="form-select">
                                            <option value="全部">全部性质</option>
                                            <option value="公办">公办</option>
                                            <option value="民办">民办</option>
                                            <option value="中外合作">中外合作</option>
                                        </select>
                                    </div>
                                </div>
                            </div>
                        </div>
                        
                        <div class="col-12 mt-2">
                            <button class="btn btn-success w-100 fw-bold btn-sm py-2" onclick="searchData()">🔍 跨维度多校联合筛选</button>
                        </div>
                    </div>
                </div>
                <div class="d-flex justify-content-center border-top bg-white rounded-bottom">
                    <button class="btn btn-light toggle-panel-btn text-muted fw-bold border" id="btn-toggle-panel" onclick="toggleFilterPanel('search-filter-area', this)">▲ 收起控制面板</button>
                </div>
            </div>

            <div class="alert alert-warning py-1 px-3 my-1" style="font-size: 13px;">💡 操作提示：支持<b>多高校多专业批量模糊联查</b>（如学校输入“山东大学 海洋大学”，专业输入“计算机 智能”），<b>【双击数据行】</b>直达历年走势看板。</div>
            
            <div class="table-container border rounded">
                <table class="table table-striped table-hover table-sm align-middle mb-0" id="table-search" style="font-size: 14px;">
                    <thead class="table-dark sticky-top">
                        <tr>
                            <th>录取年度</th><th>院校代号</th><th>院校名称</th><th>专业代号</th><th>专业名称</th><th>计划数</th><th>最低位次</th><th>梯度诊断</th><th>操作</th>
                        </tr>
                    </thead>
                    <tbody>
                        <tr><td colspan="9" class="text-center text-muted">请配置并输入位次后点击上方检索按钮...</td></tr>
                    </tbody>
                </table>
            </div>
        </div>

        <!-- Tab 2: 多维对比看板 -->
        <div class="tab-pane fade" id="compare-panel">
            <div class="row">
                <div class="col-md-3 bg-light p-3 rounded border shadow-sm">
                    <h5 class="fw-bold text-primary">高校专业对比大看板</h5>
                    <hr>
                    <div class="mb-3"><label class="form-label">目标院校名称</label><input type="text" id="txt-comp-school" class="form-control" placeholder="双击上方数据自动填充"></div>
                    <div class="mb-3"><label class="form-label">目标专业名称</label><input type="text" id="txt-comp-major" class="form-control" placeholder="双击上方数据自动填充"></div>
                    <div class="mb-3">
                        <label class="form-label fw-bold">自选图表展示控制</label>
                        <div class="form-check"><input class="form-check-input chart-cb" type="checkbox" value="line" id="cb-line" checked><label class="form-check-label" for="cb-line">📈 历年位次走势图</label></div>
                        <div class="form-check"><input class="form-check-input chart-cb" type="checkbox" value="bar" id="cb-bar" checked><label class="form-check-label" for="cb-bar">📊 历年计划招生柱状图</label></div>
                        <div class="form-check"><input class="form-check-input chart-cb" type="checkbox" value="pie" id="cb-pie" checked><label class="form-check-label" for="cb-pie">🥮 计划招生波动占比饼图</label></div>
                        <div class="form-check"><input class="form-check-input chart-cb" type="checkbox" value="radar" id="cb-radar" checked><label class="form-check-label" for="cb-radar">🕸️ 报考热度评估雷达图</label></div>
                        <div class="form-check"><input class="form-check-input chart-cb" type="checkbox" value="elasticity" id="cb-elastic" checked><label class="form-check-label" for="cb-elastic">📐 招生扩招弹性测算图</label></div>
                        <div class="form-check"><input class="form-check-input chart-cb" type="checkbox" value="cost" id="cb-cost"><label class="form-check-label" for="cb-cost">💎 填报性价比特征图</label></div>
                        <div class="form-check"><input class="form-check-input chart-cb" type="checkbox" value="stability" id="cb-stability"><label class="form-check-label" for="cb-stability">🔒 位次线抗风浪平稳图</label></div>
                    </div>
                    <button class="btn btn-primary w-100 mb-3 fw-bold" onclick="generateCompare看板()">📊 生成自选多维看板</button>
                    <div class="card p-2 mb-2 bg-white"><div class="card-body p-1" id="lbl-summary" style="font-size:13px; color:#555;">暂无多维对比摘要。</div></div>
                    <div class="card p-2 bg-white border-warning">
                        <div class="card-header bg-warning-subtle py-1 fw-bold">🔮 智能预测警示</div>
                        <div class="card-body p-1 text-secondary" id="lbl-prediction" style="font-size:13px;">尚未生成预测数据。</div>
                    </div>
                </div>
                <div class="col-md-9">
                    <div class="row" id="charts-display-container">
                        <div class="col-6" id="box-chart1"><div id="chart1" class="chart-box border rounded bg-white p-2"></div></div>
                        <div class="col-6" id="box-chart2"><div id="chart2" class="chart-box border rounded bg-white p-2"></div></div>
                        <div class="col-6" id="box-chart3"><div id="chart3" class="chart-box border rounded bg-white p-2"></div></div>
                        <div class="col-6" id="box-chart4"><div id="chart4" class="chart-box border rounded bg-white p-2"></div></div>
                        <div class="col-6 d-none" id="box-chart5"><div id="chart5" class="chart-box border rounded bg-white p-2"></div></div>
                        <div class="col-6 d-none" id="box-chart6"><div id="chart6" class="chart-box border rounded bg-white p-2"></div></div>
                        <div class="col-6 d-none" id="box-chart7"><div id="chart7" class="chart-box border rounded bg-white p-2"></div></div>
                    </div>
                </div>
            </div>
        </div>

        <!-- Tab 3: 专业变动分析 -->
        <div class="tab-pane fade" id="diff-panel">
            <div class="position-relative bg-light rounded mb-3 border shadow-sm">
                <div id="diff-filter-area" class="collapse-panel p-3">
                    <div class="row g-3 align-items-end">
                        <div class="col-md-3">
                            <label class="form-label fw-bold">基准年份 (旧 — 较早年份)</label>
                            <select id="sel-diff-base" class="form-select" onchange="handleYearChange('base')"><option value="">正在同步...</option></select>
                        </div>
                        <div class="col-md-3">
                            <label class="form-label fw-bold">对比年份 (新 — 较晚年份)</label>
                            <select id="sel-diff-comp" class="form-select" onchange="handleYearChange('comp')"><option value="">正在同步...</option></select>
                        </div>
                        <div class="col-md-3">
                            <button class="btn btn-danger w-100 fw-bold" onclick="analyzeDifferences()">⚡ 分析年度变动</button>
                        </div>
                        <div class="col-md-3">
                            <label class="form-label fw-bold">🔍 筛选变动组合</label>
                            <select id="sel-diff-filter" class="form-select" onchange="filterDiffResults()">
                                <option value="全部">全部变动</option>
                                <option value="✨新增专业">仅看 ✨新增专业</option>
                                <option value="❌停招专业">仅看 ❌停招专业</option>
                                <option value="📈计划增加">仅看 📈计划增加</option>
                                <option value="📉计划减少">仅看 📉计划减少</option>
                            </select>
                        </div>
                    </div>
                </div>
                <div class="d-flex justify-content-center border-top bg-white rounded-bottom">
                    <button class="btn btn-light toggle-panel-btn text-muted fw-bold border" onclick="toggleFilterPanel('diff-filter-area', this)">▲ 收起控制面板</button>
                </div>
            </div>
            
            <div class="alert alert-info py-2 fw-bold" id="lbl-diff-summary">选择年份后点击对比，可在此按组合条件快速筛选。</div>
            <div class="table-container border rounded">
                <table class="table table-striped table-hover align-middle mb-0" id="table-diff">
                    <thead class="table-dark sticky-top">
                        <tr>
                            <th>变动类型</th><th>院校名称</th><th>专业名称</th><th>基准年计划</th><th>对比年计划</th><th>计划增减数</th>
                        </tr>
                    </thead>
                    <tbody></tbody>
                </table>
            </div>
        </div>

        <!-- Tab 4: 志愿草稿箱 -->
        <div class="tab-pane fade" id="draft-panel">
            <div class="d-flex justify-content-between align-items-center mb-3">
                <h5 class="text-success fw-bold mb-0">📋 我的专属高报志愿清单</h5>
                <div>
                    <button class="btn btn-outline-secondary btn-sm fw-bold me-1" onclick="moveDraft(-1)">🔼 向上移动</button>
                    <button class="btn btn-outline-secondary btn-sm fw-bold me-1" onclick="moveDraft(1)">🔽 向下移动</button>
                    <button class="btn btn-outline-danger btn-sm fw-bold me-2" onclick="removeFromDraft()">❌ 移出所选清单</button>
                    <button class="btn btn-success fw-bold btn-sm" onclick="exportToExcel()">📤 导出为 Excel 志愿表</button>
                </div>
            </div>
            <p id="lbl-draft-count" class="fw-bold text-muted small">当前草稿箱内有 0 个备选志愿方案。</p>
            <div class="table-container border rounded">
                <table class="table table-bordered table-hover align-middle mb-0" id="table-draft" style="font-size:14px;">
                    <thead class="table-success text-dark">
                        <tr>
                            <th style="width: 90px;">志愿次序</th><th>院校代号</th><th>院校名称</th><th>专业代号</th><th>专业名称</th><th>计划招生数</th><th>参考年份</th><th>参考历史线位次</th>
                        </tr>
                    </thead>
                    <tbody></tbody>
                </table>
            </div>
        </div>
    </div>
</div>

<script>
const API_URL = window.location.origin;

const ALL_PROVINCES = ["北京", "天津", "上海", "重庆", "河北", "山西", "辽宁", "吉林", "黑龙江", "江苏", "浙江", "安徽", "福建", "江西", "山东", "河南", "湖北", "湖南", "广东", "海南", "四川", "贵州", "云南", "陕西", "甘肃", "青海", "台湾", "内蒙古", "广西", "西藏", "宁夏", "新疆", "香港", "澳门"];
const UNIVERSITIES_985 = new Set(["北京大学", "清华大学", "中国人民大学", "北京师范大学", "北京航空航天大学", "北京理工大学", "中国农业大学", "中央民族大学", "南开大学", "天津大学", "大连理工大学", "东北大学", "吉林大学", "哈尔滨工业大学", "复旦大学", "上海交通大学", "同济大学", "华东师范大学", "南京大学", "东南大学", "浙江大学", "中国科学技术大学", "厦门大学", "山东大学", "中国海洋大学", "武汉大学", "华中科技大学", "国防科技大学", "中南大学", "湖南大学", "中山大学", "华南理工大学", "重庆大学", "四川大学", "电子科技大学", "西安交通大学", "西北工业大学", "西北农林科技大学", "兰州大学"]);
const UNIVERSITIES_211 = new Set([...UNIVERSITIES_985, "北京交通大学", "北京科技大学", "北京邮电大学", "北京化工大学", "北京林业大学", "北京中医药大学", "北京外国语大学", "中国传媒大学", "中央财经大学", "对外经济贸易大学", "中国政法大学", "华北电力大学", "华北电力大学(北京)", "中国石油大学(北京)", "中国矿业大学(北京)", "中国地质大学(北京)", "北京工业大学", "中央音乐学院", "北京体育大学", "天津医科大学", "河北工业大学", "太原理工大学", "内蒙古大学", "辽宁大学", "大连海事大学", "东北师范大学", "延边大学", "哈尔滨工程大学", "东北农业大学", "东北林业大学", "华东理工大学", "东华大学", "上海外国语大学", "上海财经大学", "上海大学", "海军军医大学", "南京航空航天大学", "南京理工大学", "中国矿业大学", "河海大学", "江南大学", "南京农业大学", "中国药科大学", "南京师范大学", "苏州大学", "中国矿业大学(徐州)", "安徽大学", "合肥工业大学", "福州大学", "南昌大学", "中国石油大学(华东)", "郑州大学", "武汉理工大学", "华中师范大学", "华中农业大学", "中南财经政法大学", "中国地质大学(武汉)", "湖南师范大学", "暨南大学", "华南师范大学", "广西大学", "海南大学", "西南大学", "西南交通大学", "西南财经大学", "四川农业大学", "贵州大学", "云南大学", "西藏大学", "西安电子科技大学", "西北大学", "长安大学", "陕西师范大学", "空军军医大学", "青海大学", "宁夏大学", "新疆大学", "石河子大学"]);
const UNIVERSITIES_DOUBLE_FIRST = new Set([...UNIVERSITIES_211, "中国科学院大学", "北京协和医学院", "首都师范大学", "外交学院", "中国人民公安大学", "中国音乐学院", "中央美术学院", "中央戏剧学院", "天津工业大学", "天津中医药大学", "山西大学", "上海科技大学", "上海海洋大学", "上海中医药大学", "上海体育大学", "上海音乐学院", "南京邮电大学", "南京林业大学", "南京信息工程大学", "南京医科大学", "南京中医药大学", "宁波大学", "中国美术学院", "湘潭大学", "南方科技大学", "华南农业大学", "广州医科大学", "广州中医药大学", "西南石油大学", "成都理工大学", "成都中医药大学"]);
const UNIVERSITIES_NORMAL_BACHELOR = new Set(["首都医科大学", "中国社会科学院大学", "北京语言大学", "北京工商大学", "首都经济贸易大学", "北京电影学院", "国际关系学院", "北京建筑大学", "北京信息科技大学", "天津科技大学", "天津理工大学", "天津财经大学", "天津师范大学", "天津商业大学", "中国民航大学", "燕山大学", "河北大学", "河北师范大学", "河北医科大学", "河北农业大学", "石家庄铁道大学", "华北理工大学", "河北科技大学", "中北大学", "山西医科大学", "山西农业大学", "山西师范大学", "山西财经大学", "内蒙古工业大学", "内蒙古农业大学", "内蒙古师范大学", "内蒙古医科大学", "沈阳工业大学", "沈阳农业大学", "中国医科大学", "大连医科大学", "沈阳药科大学", "辽宁工程技术大学", "辽宁师范大学", "东北电力大学", "大连交通大学", "东北财经大学", "沈阳航空航天大学", "长春理工大学", "吉林农业大学", "长春工业大学", "吉林师范大学", "吉林财经大学", "哈尔滨理工大学", "黑龙江大学", "哈尔滨医科大学", "黑龙江中医药大学", "东北石油大学", "哈尔滨师范大学", "哈尔滨商业大学", "上海理工大学", "上海师范大学", "上海海事大学", "上海电力大学", "上海对外经贸大学", "上海戏剧学院", "上海应用技术大学", "华东政法大学", "南京工业大学", "江苏大学", "扬州大学", "南京审计大学", "江苏师范大学", "南通大学", "常州大学", "苏州科技大学", "南京艺术学院", "浙江工业大学", "杭州电子科技大学", "浙江工商大学", "浙江师范大学", "杭州师范大学", "中国计量大学", "浙江农林大学", "温州大学", "温州医科大学", "浙江理工大学", "浙江财经大学", "安徽医科大学", "安徽师范大学", "安徽农业大学", "安徽理工大学", "安徽工业大学", "安徽财经大学", "集美大学", "华侨大学", "福建师范大学", "福建农林大学", "福建医科大学", "福建理工大学", "厦门理工学院", "江西财经大学", "华东交通大学", "江西师范大学", "江西农业大学", "南昌航空大学", "东华理工大学", "江西理工大学", "江西中医药大学", "山东师范大学", "青岛大学", "济南大学", "曲阜师范大学", "山东农业大学", "山东科技大学", "青岛科技大学", "山东理工大学", "山东财经大学", "山东建筑大学", "山东第二医科大学", "滨州医学院", "河南科技大学", "河南理工大学", "河南农业大学", "河南师范大学", "河南工业大学", "华北水利水电大学", "郑州轻工业大学", "河南中医药大学", "新乡医学院", "武汉科技大学", "湖北大学", "三峡大学", "长江大学", "武汉工程大学", "武汉纺织大学", "湖北工业大学", "中南民族大学", "湖北中医药大学", "长沙理工大学", "湖南农业大学", "中南林业科技大学", "湖南科技大学", "湖南中医药大学", "南华大学", "吉首大学", "深圳大学", "广东工业大学", "南方医科大学", "广东外语外贸大学", "广州大学", "汕头大学", "东莞理工学院", "广东医科大学", "广西师范大学", "桂林电子科技大学", "广西医科大学", "广西民族大学", "海南师范大学", "海南医科大学", "重庆邮电大学", "重庆交通大学", "重庆医科大学", "重庆师范大学", "重庆理工大学", "西南政法大学", "四川师范大学", "西南科技大学", "成都信息工程大学", "西华大学", "中国民用航空飞行学院", "四川外国语大学", "西南医科大学", "川北医学院", "贵州师范大学", "贵州医科大学", "遵义医科大学", "云南师范大学", "昆明医科大学", "昆明理工大学", "西藏民族大学", "西藏藏医药大学", "西安建筑科技大学", "西安理工大学", "西安科技大学", "陕西科技大学", "西安邮电大学", "西北政法大学", "西安工业大学", "西安工程大学", "西安外国语大学", "西安财经大学", "兰州理工大学", "兰州交通大学", "西北师范大学", "甘肃农业大学", "甘肃中医药大学", "青海师范大学", "青海民族大学", "北方民族大学", "宁夏师范大学", "新疆农业大学", "新疆医科大学", "新疆师范大学", "塔里木大学"]);

let availableYears = [];
let draftList = [];
let allDiffResults = [];
let selectedDraftIndex = -1;
let echartsInstances = [];

window.onload = async function() {
    initUIComponents();
    await fetchAvailableYears();
};

function initUIComponents() {
    const provSel = document.getElementById('sel-provinces');
    ALL_PROVINCES.forEach(p => provSel.add(new Option(p, p)));
}

async function fetchAvailableYears() {
    try {
        const response = await fetch(API_URL + '/?action=years');
        const json = await response.json();
        if(json.success && json.years) {
            availableYears = json.years;
            document.getElementById('db-status').className = "badge bg-success fs-6 p-2 w-100";
            document.getElementById('db-status').innerText = "🎉 成功打通云端 Worker 与 D1 数据库！可用历史投档表：" + availableYears.map(y => y + "年").join(', ');
            renderYearOptions();
        }
    } catch (e) {
        document.getElementById('db-status').className = "badge bg-danger fs-6 p-2 w-100";
        document.getElementById('db-status').innerText = "❌ 连接 Workers 异常，请确保绑定了正确的 D1 数据库实例并命名为 DB";
        console.error(e);
    }
}

function renderYearOptions() {
    const container = document.getElementById('year-checkboxes');
    const baseDiffSel1 = document.getElementById('sel-diff-base');
    const baseDiffSel2 = document.getElementById('sel-diff-comp');
    
    container.innerHTML = '';
    baseDiffSel1.innerHTML = '';
    baseDiffSel2.innerHTML = '';

    availableYears.forEach((year, index) => {
        container.innerHTML += '<div class="form-check form-check-inline m-0">' +
            '<input class="form-check-input year-cb" type="checkbox" value="' + year + '" id="cb-yr-' + year + '" ' + (index===0?'checked':'') + '>' +
            '<label class="form-check-label small" for="cb-yr-' + year + '">' + year + '年</label>' +
            '</div>';
        baseDiffSel1.add(new Option(year + "年", year));
        baseDiffSel2.add(new Option(year + "年", year));
    });

    if(availableYears.length >= 2) {
        baseDiffSel1.value = availableYears[1];
        baseDiffSel2.value = availableYears[0];
    }
}

function handleYearChange(changedType) {
    const baseDiffSel1 = document.getElementById('sel-diff-base');
    const baseDiffSel2 = document.getElementById('sel-diff-comp');
    let baseYear = parseInt(baseDiffSel1.value);
    let compYear = parseInt(baseDiffSel2.value);
    if (!baseYear || !compYear) return;

    if (baseYear >= compYear) {
        if (changedType === 'base') {
            let possibleComp = availableYears.find(y => parseInt(y) > baseYear);
            if (possibleComp) {
                baseDiffSel2.value = possibleComp;
            } else {
                baseDiffSel2.value = baseYear;
                let prevYear = availableYears.find(y => parseInt(y) < baseYear);
                if (prevYear) baseDiffSel1.value = prevYear;
            }
        } else {
            let possibleBase = [...availableYears].reverse().find(y => parseInt(y) < compYear);
            if (possibleBase) {
                baseDiffSel1.value = possibleBase;
            } else {
                baseDiffSel1.value = compYear;
                let nextYear = [...availableYears].reverse().find(y => parseInt(y) > compYear);
                if (nextYear) baseDiffSel2.value = nextYear;
            }
        }
    }
}

function toggleFilterPanel(panelId, btnElement) {
    const panel = document.getElementById(panelId);
    if (panel.classList.contains('d-none') || panel.style.display === 'none') {
        panel.classList.remove('d-none');
        panel.style.display = 'block';
        btnElement.innerText = "▲ 收起控制面板";
    } else {
        panel.classList.add('d-none');
        panel.style.display = 'none';
        btnElement.innerText = "▼ 展开控制面板";
    }
}

function getSchoolInfo(schoolName) {
    let prov = "外省";
    for(let p of ALL_PROVINCES) {
        if(schoolName.includes(p)) { prov = p; break; }
    }
    if(prov === "外省" && (schoolName.includes("大学") || schoolName.includes("学院"))) prov = "山东";

    let levels = [];
    if(UNIVERSITIES_985.has(schoolName)) levels.push("985");
    if(UNIVERSITIES_211.has(schoolName)) levels.push("211");
    if(UNIVERSITIES_DOUBLE_FIRST.has(schoolName)) levels.push("双一流");
    
    let isJunior = (schoolName.includes("职业") || schoolName.includes("专科") || schoolName.includes("高等专科"));
    if(UNIVERSITIES_NORMAL_BACHELOR.has(schoolName) || (levels.length === 0 && !isJunior)) {
        levels.push("普通本科");
    }
    if(isJunior) levels.push("专科");

    let cooperateKeywords = ["温州肯恩", "西交利物浦", "昆山杜克", "上海纽约", "深圳北理莫斯科", "香港中文大学", "联合学院", "合作", "中外"];
    let isCooperative = cooperateKeywords.some(kw => schoolName.includes(kw));
    let nature = "公办";
    if(isCooperative) nature = "中外合作";
    else if(schoolName.includes("民办") || schoolName.includes("独立学院") || schoolName.includes("创业") || schoolName.includes("科技")) nature = "民办";

    return { prov, levels, nature };
}

function diagnoseRank(userRank, targetRank) {
    if(targetRank === 999999) return { text: "🟢 绝对安全(保底)", color: "text-success fw-bold" };
    let diff = targetRank - userRank;
    if(diff < -1000) return { text: "🔥 极具挑战(冲刺)", color: "text-danger fw-bold" };
    if(diff >= -1000 && diff < 1500) return { text: "⚖️ 把握较大(稳妥)", color: "text-warning fw-bold" };
    return { text: "🛡️ 非常安全(保底)", color: "text-primary fw-bold" };
}

async function searchData() {
    let checkedYears = Array.from(document.querySelectorAll('.year-cb:checked')).map(cb => cb.value);
    if(checkedYears.length === 0) return alert("请至少选择一个需要匹配的年份表！");
    
    let rankInput = document.getElementById('txt-rank').value.trim();
    if(!rankInput) return alert("请输入考生的当前高考省排位次！");
    
    let userRank = parseInt(rankInput);
    let minRank = userRank - (parseInt(document.getElementById('txt-range-up').value) || 0);
    let maxRank = userRank + (parseInt(document.getElementById('txt-range-down').value) || 0);
    
    let schoolKw = document.getElementById('txt-school').value.trim();
    let majorKw = document.getElementById('txt-major').value.trim();

    let selProv = document.getElementById('sel-provinces').value;
    let selLevel = document.getElementById('sel-levels').value;
    let selNature = document.getElementById('sel-natures').value;

    let tbody = document.querySelector('#table-search tbody');
    tbody.innerHTML = '<tr><td colspan="9" class="text-center text-primary fw-bold">正在通过 Workers 检索边缘 D1 节点，请稍候...</td></tr>';

    let mergedResults = [];
    for (let year of checkedYears) {
        try {
            const res = await fetch(API_URL + '/?action=search', {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ year, minRank, maxRank, schoolKw, majorKw })
            });
            const json = await res.json();
            if (json.success && json.results) {
                json.results.forEach(row => {
                    row.sourceYear = year;
                    mergedResults.push(row);
                });
            }
        } catch (err) { console.error("网络检索错误:", err); }
    }

    tbody.innerHTML = '';
    if(mergedResults.length === 0) {
        tbody.innerHTML = '<tr><td colspan="9" class="text-center text-muted">未在所选排位范围内检索到任何匹配的高校与专业组合！</td></tr>';
        return;
    }

    let filteredCount = 0;
    mergedResults.forEach(item => {
        let meta = getSchoolInfo(item.院校名称);
        if(selProv !== "全部" && meta.prov !== selProv) return;
        if(selLevel !== "全部" && !meta.levels.includes(selLevel)) return;
        if(selNature !== "全部" && meta.nature !== selNature) return;

        filteredCount++;
        let diag = diagnoseRank(userRank, Number(item.最低位次));
        let rankShow = Number(item.最低位次) === 999999 ? "未招满" : item.最低位次;

        let tr = document.createElement('tr');
        tr.style.cursor = 'pointer';
        
        // 检查当前项是否已被加入草稿箱
        let isCollected = draftList.some(d => d.sCode === item.院校代号 && d.mCode === item.专业代号);
        let btnText = isCollected ? "✔️ 已收藏" : "⭐ 收藏";
        let btnClass = isCollected ? "btn-secondary" : "btn-warning";

        tr.innerHTML = '<td>' + item.sourceYear + '年</td><td>' + item.院校代号 + '</td>' +
            '<td class="text-primary fw-bold">' + item.院校名称 + '</td>' +
            '<td>' + item.专业代号 + '</td>' +
            '<td>' + item.专业名称 + '</td>' +
            '<td>' + (item.计划数 || '-') + '</td>' +
            '<td class="fw-bold text-danger">' + rankShow + '</td>' +
            '<td class="' + diag.color + '">' + diag.text + '</td>' +
            '<td><button class="btn ' + btnClass + ' btn-sm fw-bold px-2 py-0" style="font-size:12px;">' + btnText + '</button></td>';
        
        tr.addEventListener('dblclick', () => {
            document.getElementById('txt-comp-school').value = item.院校名称;
            document.getElementById('txt-comp-major').value = item.专业名称;
            new bootstrap.Tab(document.getElementById('compare-tab')).show();
            generateCompare看板();
        });

        tr.querySelector('button').addEventListener('click', (e) => {
            e.stopPropagation();
            toggleDraftBox(item, item.sourceYear, rankShow, e.target);
        });

        tbody.appendChild(tr);
    });

    if(filteredCount === 0) {
        tbody.innerHTML = '<tr><td colspan="9" class="text-center text-muted">命中初筛数据，但在进行过滤后被清空。</td></tr>';
    } else {
        const filterArea = document.getElementById('search-filter-area');
        const toggleBtn = document.getElementById('btn-toggle-panel');
        if (filterArea.style.display !== 'none') {
            toggleFilterPanel('search-filter-area', toggleBtn);
        }
    }
}

async function generateCompare看板() {
    let school = document.getElementById('txt-comp-school').value.trim();
    let major = document.getElementById('txt-comp-major').value.trim();
    if(!school || !major) return alert("请先指定有效的对比目标院校及专业名称！");

    echartsInstances.forEach(ins => ins.dispose());
    echartsInstances = [];

    try {
        const res = await fetch(API_URL + '/?action=compare', {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ school, major, years: availableYears })
        });
        const json = await res.json();
        
        if (json.success && json.historyData) {
            let validYears = [], historyRanks = [], historyPlans = [];
            let summaryText = '<b>分析目标：</b> ' + school + ' — ' + major + '<br/><br/>';

            let renderData = [...json.historyData].reverse();

            renderData.forEach(d => {
                if(d.rank && d.rank !== 999999) {
                    validYears.push(d.year + "年");
                    historyRanks.push(d.rank);
                    historyPlans.push(d.plan);
                    summaryText += '📅 <b>' + d.year + '年：</b>最低投档位次：' + d.rank + '名，计划数：' + d.plan + '人<br/>';
                } else if(d.rank === 999999) {
                    summaryText += '📅 <b>' + d.year + '年：</b>该专业当年未招满<br/>';
                } else {
                    summaryText += '📅 <b>' + d.year + '年：</b>无招生记录<br/>';
                }
            });

            document.getElementById('lbl-summary').innerHTML = summaryText;

            let predBox = document.getElementById('lbl-prediction');
            if(historyPlans.length >= 2) {
                let lastPlan = historyPlans[historyPlans.length - 1];
                let prevPlan = historyPlans[historyPlans.length - 2];
                let diffPlan = lastPlan - prevPlan;
                let predMsg = "<b>最新名额对比趋势：</b><br/>";
                if (diffPlan > 0) {
                    let pct = ((diffPlan/prevPlan)*100).toFixed(1);
                    predMsg += '📈 计划名额增加了 <b>' + diffPlan + '</b> 人（扩招 <b>' + pct + '%</b>）。<br/>' +
                               '<span class="text-success fw-bold">💡 智能高报预测：</span><br/>' +
                               '招生指标增加，录取门槛通常会<b>有所下移</b>，建议大胆积极作为冲刺/稳妥志愿填报！';
                } else if (diffPlan < 0) {
                    let pct = ((Math.abs(diffPlan)/prevPlan)*100).toFixed(1);
                    predMsg += '📉 计划名额减少了 <b>' + Math.abs(diffPlan) + '</b> 人（缩招 <b>' + pct + '%</b>）。<br/>' +
                               '<span class="text-danger fw-bold">⚠️ 填报避坑警告：</span><br/>' +
                               '该专业严重缩招，竞争加剧。<b>最低位次线概率攀升</b>，切勿盲目用来作为兜底！';
                } else {
                    let sum = historyRanks.reduce((a, b) => a + b, 0);
                    let avg = Math.round(sum / historyRanks.length);
                    predMsg += '⚖️ 招生计划平稳持平。<br/>预测难度波动极小，近几年投档平均水平（均值约 <b>' + avg + '</b> 名）极具参考价值。';
                }
                predBox.innerHTML = predMsg;
            } else {
                predBox.innerHTML = "历史数据样本较少，无法生成精准的变动联动趋势预测。";
            }

            let selectedCharts = Array.from(document.querySelectorAll('.chart-cb:checked')).map(cb => cb.value);
            for(let i=1; i<=7; i++) {
                document.getElementById('box-chart' + i).classList.add('d-none');
                document.getElementById('chart' + i).innerHTML = '';
            }

            selectedCharts.forEach((type, idx) => {
                let currentIdx = idx + 1;
                let boxId = 'box-chart' + currentIdx;
                let chartId = 'chart' + currentIdx;
                
                document.getElementById(boxId).classList.remove('d-none');
                let element = document.getElementById(chartId);
                let myChart = echarts.init(element);
                echartsInstances.push(myChart);
                let option = {};

                if(type === 'line') {
                    option = {
                        title: { text: '历年最低投档位次趋势', textStyle: {fontSize: 12} },
                        tooltip: { trigger: 'axis' },
                        xAxis: { type: 'category', data: validYears },
                        yAxis: { type: 'value', inverse: true, scale: true },
                        series: [{ data: historyRanks, type: 'line', label: {show:true}, itemStyle:{color:'#E74C3C'} }]
                    };
                } else if(type === 'bar') {
                    option = {
                        title: { text: '历年招生计划变化', textStyle: {fontSize: 12} },
                        tooltip: { trigger: 'axis' },
                        xAxis: { type: 'category', data: validYears },
                        yAxis: { type: 'value' },
                        series: [{ data: historyPlans, type: 'bar', label: {show:true}, itemStyle:{color:'#3498DB'} }]
                    };
                } else if(type === 'pie') {
                    let latestPlan = historyPlans[historyPlans.length - 1] || 0;
                    let pieData = [{ value: latestPlan, name: '最新计划 (' + latestPlan + '人)' }];
                    if(historyPlans.length > 1) {
                        let sum = historyPlans.slice(0, -1).reduce((a,b)=>a+b, 0);
                        let avg = Math.round(sum / (historyPlans.length - 1));
                        pieData.push({ value: Math.max(1, Math.abs(avg - latestPlan)), name: '历史均值变动差' });
                    }
                    option = {
                        title: { text: '最新招生构成', textStyle: {fontSize: 12}, left: 'center' },
                        tooltip: { trigger: 'item' },
                        series: [{ type: 'pie', radius: '50%', data: pieData }]
                    };
                } else if(type === 'radar') {
                    let planSum = historyPlans.reduce((a,b)=>a+b, 0);
                    let planAvg = planSum / (historyPlans.length || 1);
                    let scaleScore = Math.min(10.0, Math.max(2.0, planAvg * 0.8)).toFixed(1);
                    option = {
                        title: { text: '大数据高报指数雷达', textStyle: {fontSize: 12} },
                        radar: {
                            indicator: [
                                { name: '扩招丰裕度', max: 10 }, { name: '填报性价比', max: 10 },
                                { name: '冲刺可行度', max: 10 }, { name: '保底安全率', max: 10 }
                            ]
                        },
                        series: [{ type: 'radar', data: [{ value: [scaleScore, 7.0, 6.5, 8.0], name: '维度特征评分' }] }]
                    };
                } else if(type === 'elasticity') {
                    option = {
                        title: { text: '📐 招生扩招弹性测算分布', textStyle: {fontSize: 12} },
                        tooltip: { trigger: 'axis' },
                        xAxis: { type: 'category', data: validYears },
                        yAxis: { type: 'value' },
                        series: [{ data: historyPlans.map(p => (p * 1.15).toFixed(0)), type: 'line', smooth: true, itemStyle:{color:'#2ECC71'} }]
                    };
                } else if(type === 'cost') {
                    option = {
                        title: { text: '💎 填报性价比评估区', textStyle: {fontSize: 12} },
                        xAxis: { type: 'value', name: '计划' },
                        yAxis: { type: 'value', name: '名次', inverse: true },
                        series: [{ data: historyPlans.map((p, i) => [p, historyRanks[i]]), type: 'scatter', symbolSize: 15, itemStyle:{color:'#9B59B6'} }]
                    };
                } else if(type === 'stability') {
                    option = {
                        title: { text: '🔒 位次线抗风浪平稳区间', textStyle: {fontSize: 12} },
                        tooltip: { trigger: 'axis' },
                        xAxis: { type: 'category', data: validYears },
                        yAxis: { type: 'value', scale: true },
                        series: [{ data: historyRanks.map(r => Math.abs(r * 0.05).toFixed(0)), type: 'bar', itemStyle:{color:'#F1C40F'} }]
                    };
                }
                myChart.setOption(option);
            });
        }
    } catch (e) { alert("多维看板拉取失败，请检查 Workers 的 D1连接"); }
}

async function analyzeDifferences() {
    let baseYear = document.getElementById('sel-diff-base').value;
    let compYear = document.getElementById('sel-diff-comp').value;
    if(!baseYear || !compYear) return alert("请选择需要比较的年份！");
    if(baseYear === compYear) return alert("请选择两个不一样的年份进行对比分析！");

    let loadFullTable = async (year) => {
        let map = {};
        try {
            let res = await fetch(API_URL + '/?action=diff', {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ year })
            });
            let json = await res.json();
            if(json.success && json.results) {
                json.results.forEach(row => {
                    let key = row.院校名称 + "_" + row.专业名称;
                    map[key] = { plan: parseInt(row.计划数), sCode: row.院校代号, mCode: row.专业代号 };
                });
            }
        } catch(e) { console.error(e); }
        return map;
    };

    document.getElementById('lbl-diff-summary').innerText = "正在从云端拉取全量年度对比方案数据，请稍候...";
    let baseMap = await loadFullTable(baseYear);
    let mapKeysCount = Object.keys(baseMap).length;
    if(mapKeysCount === 0) return alert("未成功获取到基准年份数据，请检查后端表结构。");

    let compMap = await loadFullTable(compYear);

    let baseKeys = Object.keys(baseMap);
    let compKeys = Object.keys(compMap);

    allDiffResults = [];

    compKeys.forEach(k => {
        if(!baseMap[k]) {
            let parts = k.split("_");
            allDiffResults.push({ type: "✨新增专业", school: parts[0], major: parts[1], basePlan: 0, compPlan: compMap[k].plan, diff: compMap[k].plan });
        }
    });

    baseKeys.forEach(k => {
        if(!compMap[k]) {
            let parts = k.split("_");
            allDiffResults.push({ type: "❌停招专业", school: parts[0], major: parts[1], basePlan: baseMap[k].plan, compPlan: 0, diff: -baseMap[k].plan });
        }
    });

    baseKeys.forEach(k => {
        if(compMap[k]) {
            let diffVal = compMap[k].plan - baseMap[k].plan;
            let parts = k.split("_");
            if(diffVal > 0) {
                allDiffResults.push({ type: "📈计划增加", school: parts[0], major: parts[1], basePlan: baseMap[k].plan, compPlan: compMap[k].plan, diff: diffVal });
            } else if(diffVal < 0) {
                allDiffResults.push({ type: "📉计划减少", school: parts[0], major: parts[1], basePlan: baseMap[k].plan, compPlan: compMap[k].plan, diff: diffVal });
            }
        }
    });

    filterDiffResults();
    toggleFilterPanel('diff-filter-area', document.querySelector('#diff-panel .toggle-panel-btn'));
}

function filterDiffResults() {
    let filterVal = document.getElementById('sel-diff-filter').value;
    let tbody = document.querySelector('#table-diff tbody');
    tbody.innerHTML = '';

    let newCount=0, delCount=0, addCount=0, subCount=0;
    allDiffResults.forEach(r => {
        if(r.type.includes("新增")) newCount++;
        if(r.type.includes("停招")) delCount++;
        if(r.type.includes("增加")) addCount++;
        if(r.type.includes("减少")) subCount++;
    });

    let showData = filterVal === "全部" ? allDiffResults : allDiffResults.filter(r => r.type === filterVal);
    
    document.getElementById('lbl-diff-summary').innerHTML = 
        '📊 对比概算：基准年比对比年更早。新增专业 ' + newCount + ' 个 | 停招专业 ' + delCount + ' 个 | ' +
        '扩招专业 ' + addCount + ' 个 | 缩招专业 ' + subCount + ' 个。当前列表呈现：' + showData.length + ' 条数据';

    showData.forEach(r => {
        let tr = document.createElement('tr');
        tr.innerHTML = '<td>' + r.type + '</td><td>' + r.school + '</td><td>' + r.major + '</td>' +
            '<td>' + r.basePlan + '</td><td>' + r.compPlan + '</td>' +
            '<td class="' + (r.diff>0?'text-danger':'text-success') + ' fw-bold">' + (r.diff > 0 ? '+' + r.diff : r.diff) + '</td>';
        tbody.appendChild(tr);
    });
}

function toggleDraftBox(item, year, rankShow, btnElement) {
    let existingIndex = draftList.findIndex(d => d.sCode === item.院校代号 && d.mCode === item.专业代号);
    
    if (existingIndex > -1) {
        // 已经收藏，自动取消收藏
        draftList.splice(existingIndex, 1);
        btnElement.innerText = "⭐ 收藏";
        btnElement.className = "btn btn-warning btn-sm fw-bold px-2 py-0";
    } else {
        // 未收藏，静默加入草稿箱
        draftList.push({
            sCode: item.院校代号, sName: item.院校名称, mCode: item.专业代号, mName: item.专业名称,
            plan: item.计划数, year: year + "年", rank: rankShow
        });
        btnElement.innerText = "✔️ 已收藏";
        btnElement.className = "btn btn-secondary btn-sm fw-bold px-2 py-0";
    }

    renderDraftTable();
}

function renderDraftTable() {
    let tbody = document.querySelector('#table-draft tbody');
    tbody.innerHTML = '';
    document.getElementById('lbl-draft-count').innerText = "当前草稿箱内已保存 " + draftList.length + " 个目标志愿。";
    
    draftList.forEach((item, idx) => {
        let tr = document.createElement('tr');
        if(idx === selectedDraftIndex) tr.classList.add('tr-selected');
        tr.innerHTML = '<td>第 ' + (idx + 1) + ' 志愿</td>' +
            '<td>' + item.sCode + '</td>' +
            '<td class="fw-bold">' + item.sName + '</td>' +
            '<td>' + item.mCode + '</td>' +
            '<td>' + item.mName + '</td>' +
            '<td>' + (item.plan || '-') + '</td>' +
            '<td>' + item.year + '</td>' +
            '<td class="text-danger fw-bold">' + item.rank + '</td>';
        tr.addEventListener('click', () => {
            selectedDraftIndex = idx;
            renderDraftTable();
        });
        tbody.appendChild(tr);
    });
}

function moveDraft(direction) {
    if(selectedDraftIndex === -1) return alert("请点击选中任意一栏数据后再调整位置！");
    let target = selectedDraftIndex + direction;
    if(target < 0 || target >= draftList.length) return;
    
    let temp = draftList[selectedDraftIndex];
    draftList[selectedDraftIndex] = draftList[target];
    draftList[target] = temp;
    
    selectedDraftIndex = target;
    renderDraftTable();
}

function removeFromDraft() {
    if(selectedDraftIndex === -1) return alert("请先鼠标点击选中草稿箱内要移除的志愿行数据！");
    
    let removedItem = draftList[selectedDraftIndex];
    draftList.splice(selectedDraftIndex, 1);
    selectedDraftIndex = -1;
    renderDraftTable();
    
    // 如果当前搜索列表里有这一项，将其按钮同步恢复为可收藏状态
    let searchRows = document.querySelectorAll('#table-search tbody tr');
    searchRows.forEach(row => {
        let tds = row.querySelectorAll('td');
        if(tds.length >= 5 && tds[1].innerText === removedItem.sCode && tds[3].innerText === removedItem.mCode) {
            let btn = row.querySelector('button');
            if(btn) {
                btn.innerText = "⭐ 收藏";
                btn.className = "btn btn-warning btn-sm fw-bold px-2 py-0";
            }
        }
    });
}

function exportToExcel() {
    if(draftList.length === 0) return alert("志愿草稿箱空空如也，无法生成报表！");
    
    let excelRows = draftList.map((item, idx) => ({
        "真实填报次序": '第 ' + (idx + 1) + ' 志愿',
        "院校代号": item.sCode,
        "院校名称": item.sName,
        "专业代号": item.mCode,
        "专业名称": item.mName,
        "最新计划招生数": item.plan,
        "参考投档年份": item.year,
        "参考历史线位次": item.rank
    }));

    let ws = XLSX.utils.json_to_sheet(excelRows);
    let wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "填报志愿大表单");
    XLSX.writeFile(wb, "我的山东高考志愿草稿方案表.xlsx");
}
</script>
<script src="https://cdn.jsdelivr.net/npm/bootstrap@5.3.0/dist/js/bootstrap.bundle.min.js"></script>
</body>
</html>
`;