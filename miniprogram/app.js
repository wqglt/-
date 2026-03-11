App({
  onLaunch: function () {
      if (!wx.cloud) {
          console.error('请使用 2.2.3 或以上的基础库以使用云能力');
      } else {
          wx.cloud.init({
              // 环境 ID
              env: 'cloud1-9ggj1qa844ab9d15',
              traceUser: true,
          });
      }
  }
});
