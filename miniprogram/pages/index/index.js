/**
 * 智安说 V1.0 - 核心逻辑 (完整功能：派单 + 预览 + 自动生成海报 + 修复画图卡死)
 */
const app = getApp();

Page({
  data: {
    activeTab: 'report',
    imageList: [],
    level: '',
    category: '',
    description: '',
    historyList: [],
    categories: ['人', '机', '物', '环', '管'],
    
    // 二级联动派单数据
    deptMap: {}, 
    multiArray: [['暂无部门']], 
    multiIndex: [0, 0],
    
    currentUserCompanyId: '',
    currentUserReporterName: '',
    currentUserRole: '' 
  },

  onLoad: function() {
    if (wx.cloud) {
      wx.cloud.init({ env: 'cloud1-9ggj1qa844ab9d15', traceUser: true });
      this.fetchEmployeeList(); 
    }
  },

  // 静默检查企业身份
  fetchEmployeeList: async function() {
    const db = wx.cloud.database();
    try {
      const userRes = await db.collection('sys_users').get();
      const user = userRes.data.find(u => u.company_id);
      
      if (user) {
        const companyId = user.company_id;
        const res = await db.collection('sys_users').where({ company_id: companyId }).get();
        
        const deptMap = {};
        res.data.forEach(emp => {
          const dept = emp.department || '未分配';
          if (!deptMap[dept]) deptMap[dept] = [];
          deptMap[dept].push(emp);
        });
        
        const depts = Object.keys(deptMap);
        this.setData({
          deptMap: deptMap,
          multiArray: [['暂不指派', ...depts], ['由管理员后台分发']],
          multiIndex: [0, 0],
          currentUserCompanyId: companyId,
          currentUserReporterName: user.name,
          currentUserRole: user.role || 'employee' 
        });
      }
    } catch (e) { 
      console.log('未检测到企业身份，保持个人单机模式', e); 
    }
  },

  // 派单联动选择器逻辑
  bindMultiPickerColumnChange: function(e) {
    const data = {
      multiArray: this.data.multiArray,
      multiIndex: this.data.multiIndex
    };
    data.multiIndex[e.detail.column] = e.detail.value;

    if (e.detail.column === 0) {
      if (e.detail.value === 0) { 
        data.multiArray[1] = ['由管理员后台分发'];
      } else { 
        const selectedDept = data.multiArray[0][e.detail.value];
        const emps = this.data.deptMap[selectedDept] || [];
        data.multiArray[1] = emps.length > 0 ? emps.map(emp => emp.name) : ['暂无人员'];
      }
      data.multiIndex[1] = 0; 
    }
    this.setData(data);
  },

  bindMultiPickerChange: function(e) {
    this.setData({ multiIndex: e.detail.value });
  },

  // 基础交互
  switchTab: function(e) { 
    this.setData({ activeTab: e.currentTarget.dataset.tab }); 
    if(e.currentTarget.dataset.tab === 'history') this.fetchHistory(); 
  },
  selectLevel: function(e) { this.setData({ level: e.currentTarget.dataset.value }); },
  selectCategory: function(e) { this.setData({ category: e.currentTarget.dataset.value }); },
  inputDesc: function(e) { this.setData({ description: e.detail.value }); },

  chooseImage: function() {
    wx.chooseMedia({
      count: 4 - this.data.imageList.length,
      mediaType: ['image'],
      success: (res) => {
        this.setData({ imageList: this.data.imageList.concat(res.tempFiles.map(f => f.tempFilePath)) });
      }
    });
  },
  
  removeImage: function(e) {
    const list = this.data.imageList;
    list.splice(e.currentTarget.dataset.index, 1);
    this.setData({ imageList: list });
  },

  callAiDiagnosis: async function() {
    if (this.data.imageList.length === 0) return wx.showToast({ title: '请先拍图', icon: 'none' });
    wx.showLoading({ title: 'AI 诊断中...', mask: true });
    try {
      const up = await wx.cloud.uploadFile({ cloudPath: 'ai_temp/' + Date.now() + '.jpg', filePath: this.data.imageList[0] });
      const res = await wx.cloud.callFunction({ name: 'aiAnalyze', data: { fileID: up.fileID } });
      wx.hideLoading();
      if (res.result && res.result.success) {
        this.setData({ level: res.result.data.level, category: res.result.data.category, description: res.result.data.description });
        wx.showToast({ title: 'AI 识别完成' });
      }
      wx.cloud.deleteFile({ fileList: [up.fileID] });
    } catch (e) {
      wx.hideLoading();
      wx.showToast({ title: 'AI 繁忙', icon: 'none' });
    }
  },

  // 【核心修复】：预览海报逻辑增加明确提示
  generateCardOnly: function() {
    console.log("【调试】触发了预览草稿按钮");
    
    if (this.data.imageList.length === 0) {
      wx.showToast({ title: '请先添加现场照片', icon: 'none', duration: 2000 });
      return;
    }
    if (!this.data.level) {
      wx.showToast({ title: '请先选择隐患等级', icon: 'none', duration: 2000 });
      return;
    }
    
    let assigneeName = '';
    if (this.data.multiIndex[0] > 0) { 
      const deptName = this.data.multiArray[0][this.data.multiIndex[0]];
      const empName = this.data.multiArray[1][this.data.multiIndex[1]];
      const emps = this.data.deptMap[deptName] || [];
      const emp = emps.find(e => e.name === empName);
      if (emp) assigneeName = emp.name;
    }
    
    const postData = { ...this.data, assignee_name: assigneeName };
    this.drawSharePoster(postData, false);
  },

  // 上报后自动弹出海报
  submitAndGenerate: async function() {
    if (this.data.imageList.length === 0) return wx.showToast({ title: '请先添加现场照片', icon: 'none' });
    if (!this.data.level) return wx.showToast({ title: '请选择隐患等级', icon: 'none' });
    
    wx.showLoading({ title: '正在提交...', mask: true });
    
    let assigneeName = '';
    let assigneeOpenid = '';
    let currentStatus = '待整改';

    if (this.data.multiIndex[0] > 0) { 
      const deptName = this.data.multiArray[0][this.data.multiIndex[0]];
      const empName = this.data.multiArray[1][this.data.multiIndex[1]];
      const emps = this.data.deptMap[deptName] || [];
      const emp = emps.find(e => e.name === empName);
      if (emp) {
        assigneeName = emp.name;
        assigneeOpenid = emp._openid;
        currentStatus = '整改中'; 
      }
    }

    const postData = { ...this.data, assignee_name: assigneeName };
    const db = wx.cloud.database();
    try {
      const tasks = this.data.imageList.map((p, i) => wx.cloud.uploadFile({
        cloudPath: 'hazards/' + Date.now() + '_' + i + '.png',
        filePath: p
      }));
      const uploadRes = await Promise.all(tasks);
      
      await db.collection('hazard_records').add({
        data: {
          level: this.data.level,
          category: this.data.category,
          description: this.data.description,
          images: uploadRes.map(r => r.fileID),
          company_id: this.data.currentUserCompanyId || 'personal',
          reporter_name: this.data.currentUserReporterName || '匿名上报',
          assignee_name: assigneeName,
          assignee_openid: assigneeOpenid,
          status: currentStatus,
          createTime: db.serverDate()
        }
      });
      
      wx.hideLoading();
      wx.showToast({ title: '上报成功', icon: 'success' });
      
      this.setData({ activeTab: 'history', imageList: [], description: '', level: '', category: '', multiIndex: [0, 0] });
      this.fetchHistory();
      
      // 延迟画海报
      setTimeout(() => this.drawSharePoster(postData, true), 800);
      
    } catch (e) {
      wx.hideLoading();
      wx.showToast({ title: '提交失败', icon: 'none' });
      console.error(e);
    }
  },

  fetchHistory: function() {
    wx.showLoading({ title: '加载中...' });
    const db = wx.cloud.database();
    let query = {};
    if (this.data.currentUserCompanyId) {
        query = { company_id: this.data.currentUserCompanyId }; 
    }

    db.collection('hazard_records').where(query).orderBy('createTime', 'desc').get().then(res => {
      const list = res.data.map(item => {
        let dateStr = "刚刚";
        if (item.createTime) {
          let d = new Date(item.createTime);
          if (!isNaN(d.getTime())) {
             dateStr = `${d.getMonth() + 1}月${d.getDate()}日 ${d.getHours()}:${d.getMinutes().toString().padStart(2,'0')}`;
          }
        }
        item.displayTime = dateStr;
        return item;
      });
      this.setData({ historyList: list });
      wx.hideLoading();
    }).catch(() => wx.hideLoading());
  },

  markResolved: function(e) {
    wx.showModal({
      title: '确认销账', content: '该隐患已整改完毕吗？', confirmColor: '#52c41a',
      success: (res) => {
        if (res.confirm) {
          wx.showLoading({ title: '处理中...' });
          wx.cloud.database().collection('hazard_records').doc(e.currentTarget.dataset.id).update({ data: { status: '已整改' } })
            .then(() => { wx.hideLoading(); wx.showToast({ title: '已销账' }); this.fetchHistory(); });
        }
      }
    });
  },

  regenerateCardHistory: function(e) { 
    this.drawSharePoster(e.currentTarget.dataset.item, false); 
  },

  drawSharePoster: function(dataObj, isReset) {
    const that = this;
    wx.showLoading({ title: '单据生成中...', mask: true });
    const imgs = dataObj.images || dataObj.imageList || [];
    
    // 二维码图片
    const qrCode = 'https://636c-cloud1-9ggj1qa844ab9d15-1408585282.tcb.qcloud.la/IMG_3518.jpg'; 
    
    const getImage = (url) => new Promise((resolve) => {
      if (!url) return resolve('');
      if (url.indexOf('cloud://') === 0) wx.cloud.downloadFile({ fileID: url, success: r => resolve(r.tempFilePath), fail: () => resolve('') });
      else wx.getImageInfo({ src: url, success: r => resolve(r.path), fail: () => resolve('') });
    });

    Promise.all([getImage(qrCode), getImage(imgs[0])]).then(paths => {
      const ctx = wx.createCanvasContext('shareCanvas', that);
      
      // 1. 绘制背景与头部
      ctx.setFillStyle('#FFFFFF'); ctx.fillRect(0, 0, 375, 850);
      ctx.setFillStyle('#2F80ED'); ctx.fillRect(0, 0, 375, 80);
      ctx.setFillStyle('#FFFFFF'); ctx.setFontSize(20); ctx.setTextAlign('center'); 
      ctx.fillText('隐患整改通知单', 187.5, 45);
      
      // 2. 绘制现场照片
      if (paths[1]) {
         ctx.drawImage(paths[1], 20, 100, 335, 240);
      } else {
         ctx.setFillStyle('#f5f5f5'); ctx.fillRect(20, 100, 335, 240);
      }
      
      // 3. 绘制文字信息
      ctx.setFillStyle('#333'); ctx.setFontSize(16); ctx.setTextAlign('left');
      ctx.fillText('等级：' + (dataObj.level || '暂无'), 30, 380);
      ctx.fillText('分类：' + (dataObj.category || '暂无'), 30, 415);
      
      if (dataObj.assignee_name) {
         ctx.fillText('责任人：' + dataObj.assignee_name, 30, 450);
      } else {
         ctx.fillText('责任人：待指派', 30, 450);
      }
      
      // 4. 绘制描述文字自动换行
      ctx.fillText('详情：', 30, 485);
      ctx.setFillStyle('#666'); ctx.setFontSize(14);
      let currentY = 485;
      const desc = dataObj.description || '见照片';
      const words = desc.split('');
      let line = '';
      for (let n = 0; n < words.length; n++) {
        let testLine = line + words[n];
        if (ctx.measureText(testLine).width > 260 && n > 0) {
          ctx.fillText(line, 80, currentY);
          line = words[n]; currentY += 22;
        } else { line = testLine; }
      }
      ctx.fillText(line, 80, currentY);

      // 5. 绘制底部二维码
      const footerY = Math.max(600, currentY + 60);
      if (paths[0]) ctx.drawImage(paths[0], 137.5, footerY, 100, 100);
      ctx.setFontSize(14); ctx.setFillStyle('#2F80ED'); ctx.setTextAlign('center'); 
      ctx.fillText('智安说·AI视觉识别系统', 187.5, footerY + 130);
      
      // 【重点修复区域】：强制画图并放弃使用容易卡死的 callback
      ctx.draw(); 
      
      // 强行延迟 800 毫秒，确保画布渲染完毕后导出图片
      setTimeout(() => {
        wx.canvasToTempFilePath({
          canvasId: 'shareCanvas',
          success: (res) => {
            wx.hideLoading();
            if (isReset) that.setData({ imageList: [], level: '', category: '', description: '' });
            
            wx.showActionSheet({
              itemList: ['🔍 预览海报 (长按可转发)', '💾 保存图片到手机相册'],
              success(sheetRes) {
                if (sheetRes.tapIndex === 0) wx.previewImage({ urls: [res.tempFilePath] });
                else if (sheetRes.tapIndex === 1) wx.saveImageToPhotosAlbum({ filePath: res.tempFilePath, success: () => wx.showToast({ title: '已保存' }) });
              },
              fail() { 
                // 如果用户取消了菜单，默认直接打开预览
                wx.previewImage({ urls: [res.tempFilePath] }); 
              }
            });
          },
          fail: (err) => { 
            wx.hideLoading(); 
            console.error("生成海报失败:", err);
            wx.showToast({ title: '图片导出失败', icon: 'none' });
          }
        });
      }, 800); 

    }).catch(err => {
       wx.hideLoading();
       console.error("加载图片资源失败:", err);
       wx.showToast({ title: '图片加载异常', icon: 'none' });
    });
  }
});