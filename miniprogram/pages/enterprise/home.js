/**
 * 智安说 V1.0 - 企业管理端 (SaaS 裂变版)
 * 文件路径：pages/enterprise/home.js
 */

const app = getApp();

Page({
  data: {
    sysCompanyName: '加载中...',
    userName: '',
    role: '',
    companyId: '',
    enterpriseRecords: [],
    totalRecords: 0,
    pendingRecords: 0,
    showAssignModal: false,
    employeeList: [],
    currentAssignId: ''
  },

  onLoad: function (options) {
    this.checkEnterpriseAuth();
  },

  onShow: function() {
    // 每次回到页面都刷新数据，确保状态实时
    if (this.data.companyId) {
      this.fetchEnterpriseRecords(this.data.companyId);
    }
  },

  /**
   * 1. 企业身份验证与权限识别
   */
  checkEnterpriseAuth: async function() {
    wx.showLoading({ title: '验证身份...' });
    try {
      const db = wx.cloud.database();
      const userRes = await db.collection('sys_users').get();
      
      // 🎯 核心防护：过滤掉没有名字或没绑定企业 ID 的“空记录”
      const validUsers = userRes.data.filter(u => u.name && u.company_id);
      
      if (validUsers.length === 0) {
        wx.hideLoading();
        wx.showModal({
          title: '未识别身份',
          content: '请先通过企业邀请链接加入，或联系管理员手动添加。',
          showCancel: false,
          success: () => {
            wx.redirectTo({ url: '/pages/index/index' });
          }
        });
        return;
      }

      // 🎯 智能识别：优先挑出管理员（如李厂长）以进入上帝视角
      const user = validUsers.find(u => u.role === 'admin') || validUsers[0]; 
      
      this.setData({
        sysCompanyName: user.company_name || '星火测试工厂',
        userName: user.name,
        role: user.role,
        companyId: user.company_id
      });

      // 拉取该企业下的所有数据
      this.fetchEnterpriseRecords(user.company_id);
    } catch (e) {
      wx.hideLoading();
      console.error('身份验证失败', e);
      wx.showToast({ title: '系统连接超时', icon: 'none' });
    }
  },

  /**
   * 2. 拉取全厂隐患台账 (协同模式)
   */
  fetchEnterpriseRecords: async function(companyId) {
    const db = wx.cloud.database();
    try {
      const res = await db.collection('hazard_records')
        .where({ company_id: companyId }) // 核心：通过企业 ID 隔离数据
        .orderBy('createTime', 'desc')
        .get();

      const records = res.data.map(item => {
        let dateStr = "刚刚";
        if (item.createTime) {
          let t = item.createTime;
          let d = (t && typeof t.getTime === 'function') ? new Date(t.getTime()) : ((typeof t === 'string' || typeof t === 'number') ? new Date(t) : null);
          if (d && !isNaN(d.getTime())) {
            dateStr = `${(d.getMonth() + 1).toString().padStart(2, '0')}月${d.getDate().toString().padStart(2, '0')}日`;
          }
        }
        item.displayTime = dateStr;
        return item;
      });

      const pendingCount = records.filter(r => r.status !== '已整改').length;

      this.setData({
        enterpriseRecords: records,
        totalRecords: records.length,
        pendingRecords: pendingCount
      });
      wx.hideLoading();
    } catch (e) {
      wx.hideLoading();
      console.error('拉取企业数据失败', e);
    }
  },

  /**
   * 3. 派单逻辑：打开指派弹窗
   */
  openAssignModal: async function(e) {
    const recordId = e.currentTarget.dataset.id;
    this.setData({ showAssignModal: true, currentAssignId: recordId });
    
    wx.showLoading({ title: '拉取花名册...' });
    try {
      const db = wx.cloud.database();
      // 只拉取本企业下的“员工”角色记录
      const res = await db.collection('sys_users').where({
        company_id: this.data.companyId,
        role: 'employee' 
      }).get();
      
      this.setData({ employeeList: res.data });
      wx.hideLoading();
    } catch (err) {
      wx.hideLoading();
      wx.showToast({ title: '拉取名册失败', icon: 'none' });
    }
  },

  closeAssignModal: function() {
    this.setData({ showAssignModal: false });
  },

  /**
   * 4. 派单逻辑：确认指派责任人
   */
  confirmAssign: function(e) {
    const emp = e.currentTarget.dataset.emp;
    const recordId = this.data.currentAssignId;
    
    wx.showModal({
      title: '确认指派',
      content: `确定将此任务交给【${emp.name}】负责吗？`,
      success: async (res) => {
        if (res.confirm) {
          wx.showLoading({ title: '派单中...' });
          try {
            const db = wx.cloud.database();
            await db.collection('hazard_records').doc(recordId).update({
              data: {
                assignee_name: emp.name,
                assignee_openid: emp._openid,
                status: '整改中'
              }
            });
            
            wx.hideLoading();
            wx.showToast({ title: '已成功派单' });
            this.setData({ showAssignModal: false });
            this.fetchEnterpriseRecords(this.data.companyId); 
          } catch (err) {
            wx.hideLoading();
            wx.showToast({ title: '派单操作失败', icon: 'none' });
          }
        }
      }
    });
  },

  /**
   * 5. SaaS 裂变核心：生成带参数的邀请链接
   */
  onShareAppMessage: function () {
    // 只有管理员可以发起邀请
    if (this.data.role === 'admin' && this.data.companyId) {
      return {
        title: `【${this.data.sysCompanyName}】邀请您加入安全隐患协同平台`,
        path: `/pages/index/index?invite_company=${this.data.companyId}`,
        imageUrl: '' // 可自定义分享封面
      }
    } else {
      // 普通员工分享则指向首页
      return {
        title: '智安说·AI隐患随手拍',
        path: '/pages/index/index'
      }
    }
  }
});