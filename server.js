const express = require('express');
const session = require('express-session');
const Keycloak = require('keycloak-connect');

const app = express();
const PORT = process.env.PORT || 3000;

// 简单的Session配置
const memoryStore = new session.MemoryStore();
app.use(session({
  secret: 'my-secret-key',
  resave: false,
  saveUninitialized: true,
  store: memoryStore
}));

// 配置Keycloak
const keycloak = new Keycloak({ store: memoryStore }, './keycloak.json');

// 使用Keycloak中间件
app.use(keycloak.middleware());

// 静态文件服务
app.use(express.static('public'));

// 简单的首页路由
app.get('/', (req, res) => {
  res.json({
    message: 'Keycloak Demo API',
    endpoints: {
      public: '/api/public',
      protected: '/api/protected',
      userProfile: '/api/user/profile',
      login: '/login',
      logout: '/logout'
    }
  });
});

// 公开API - 无需认证
app.get('/api/public', (req, res) => {
  res.json({ message: '这是公开接口，无需登录即可访问' });
});

// 自定义受保护中间件 - 提供更友好的认证失败处理
function protectWithFallback(roles) {
  return function(req, res, next) {
    // 检查是否已经通过认证
    if (req.kauth && req.kauth.grant) {
      // 已认证，则继续处理请求
      next();
    } else {
      // 未认证，返回友好的提示信息
      res.status(401).json({
        error: 'Unauthorized',
        message: '请先登录后再访问此资源',
        status: 401,
        redirectUrl: '/login'
      });
    }
  };
}

// 受保护API - 需要登录，使用自定义中间件
app.get('/api/protected', protectWithFallback(), (req, res) => {
  res.json({
    message: '这是受保护的接口，需要登录才能访问',
    user: req.kauth?.grant?.access_token?.content?.preferred_username || 'Unknown'
  });
});

// 用户个人信息接口 - 需要登录
app.get('/api/user/profile', protectWithFallback(), (req, res) => {
  try {
    // 从Keycloak令牌中提取用户信息
    const tokenContent = req.kauth?.grant?.access_token?.content;
    
    if (!tokenContent) {
      return res.status(400).json({
        error: 'TokenError',
        message: '无法从令牌中获取用户信息',
        status: 400
      });
    }
    
    // 提取常用的用户信息字段
    const userInfo = {
      username: tokenContent.preferred_username || 'Unknown',
      email: tokenContent.email || null,
      emailVerified: tokenContent.email_verified || false,
      firstName: tokenContent.given_name || null,
      lastName: tokenContent.family_name || null,
      fullName: tokenContent.name || null,
      userId: tokenContent.sub || 'Unknown',
      realmAccess: tokenContent.realm_access || {},
      resourceAccess: tokenContent.resource_access || {},
      issuedAt: new Date(tokenContent.iat * 1000).toISOString(),
      expiresAt: new Date(tokenContent.exp * 1000).toISOString()
    };
    
    res.json({
      message: '获取用户个人信息成功',
      user: userInfo
    });
  } catch (error) {
    console.error('获取用户信息错误:', error);
    res.status(500).json({
      error: 'InternalError',
      message: '获取用户信息时发生错误',
      status: 500
    });
  }
});

// 登录路由 - 移除protect，避免循环重定向
app.get('/login', (req, res) => {
  if (req.kauth && req.kauth.grant) {
    // 已登录则重定向到首页
    res.redirect('/');
  } else {
    // 未登录则使用Keycloak的标准认证流程
    // keycloak.protect()会自动重定向到登录页
    keycloak.protect()(req, res, () => {
      res.redirect('/');
    });
  }
});

// 登出路由
app.get('/logout', (req, res) => {
  // 使用Keycloak的logout方法进行登出
  req.kauth = null;
  req.session.destroy(() => {
    // 重定向到首页
    res.redirect('/');
  });
});

// 404错误处理中间件
app.use((req, res, next) => {
  res.status(404).json({
    error: 'Not Found',
    message: `路径 ${req.originalUrl} 不存在`,
    status: 404
  });
});

// 错误处理中间件 - 捕获所有未处理的错误
app.use((err, req, res, next) => {
  console.error('服务器错误:', err);
  res.status(500).json({
    error: 'Internal Server Error',
    message: '服务器内部发生错误',
    status: 500,
    // 在开发环境中可以包含错误详情，生产环境中应该移除
    stack: process.env.NODE_ENV === 'development' ? err.stack : undefined
  });
});

// 启动服务器
app.listen(PORT, () => {
  console.log(`Server running on http://localhost:${PORT}`);
});

