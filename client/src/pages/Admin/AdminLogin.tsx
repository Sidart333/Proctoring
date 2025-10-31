import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Form, Input, Button, Card, Typography, message, Row, Col } from 'antd';
import { UserOutlined, LockOutlined, DashboardOutlined, BarChartOutlined, SafetyOutlined } from '@ant-design/icons';
import apiService from '../../service/apiService';

const { Title, Text } = Typography;

interface LoginFormValues {
  username: string;
  password: string;
}

const AdminLogin: React.FC = () => {
  const [loading, setLoading] = useState(false);
  const navigate = useNavigate();
  const [form] = Form.useForm();

  const onFinish = async (values: LoginFormValues) => {
    setLoading(true);
    try {
      const response = await apiService.adminLogin(values.username, values.password);
      
      // Save JWT to localStorage
      if (response.token || response.jwt) {
        localStorage.setItem('jwt', response.token || response.jwt);
        message.success('Login successful!');

        // Redirect to admin dashboard
        navigate('/admin/dashboard');
      } else {
        message.error('Invalid response from server');
      }
    } catch (error) {
      message.error('Login failed. Please check your credentials.');
      console.error('Login error:', error);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div
      style={{
        display: 'flex',
        justifyContent: 'center',
        alignItems: 'center',
        minHeight: '100vh',
        background: '#f0f2f5',
        padding: '20px',
      }}
    >
      <Card
        style={{
          width: '100%',
          maxWidth: '950px',
          boxShadow: '0 20px 60px rgba(0, 0, 0, 0.1)',
          borderRadius: '16px',
          overflow: 'hidden',
        }}
        bodyStyle={{ padding: 0 }}
      >
        <Row style={{ minHeight: '550px' }}>
          {/* Left Side - Illustration/Image Section */}
          <Col xs={0} md={12} style={{ position: 'relative' }}>
            <div
              style={{
                height: '100%',
                background: 'linear-gradient(135deg, rgb(24, 144, 255) 0%, rgb(16, 100, 200) 100%)',
                display: 'flex',
                flexDirection: 'column',
                justifyContent: 'center',
                alignItems: 'center',
                padding: '40px',
                position: 'relative',
                overflow: 'hidden',
              }}
            >
              {/* Decorative Background Elements */}
              <div
                style={{
                  position: 'absolute',
                  top: '20%',
                  left: '10%',
                  width: '100px',
                  height: '100px',
                  background: 'rgba(255, 255, 255, 0.1)',
                  borderRadius: '50%',
                }}
              />
              <div
                style={{
                  position: 'absolute',
                  bottom: '15%',
                  right: '15%',
                  width: '80px',
                  height: '80px',
                  background: 'rgba(255, 255, 255, 0.1)',
                  borderRadius: '50%',
                }}
              />

              {/* Main Content */}
              <div style={{ textAlign: 'center', zIndex: 1 }}>
                <SafetyOutlined
                  style={{
                    fontSize: '80px',
                    color: 'white',
                    marginBottom: '24px',
                  }}
                />
                <Title level={2} style={{ color: 'white', margin: 0 }}>
                  Proctoring System
                </Title>
                <Text style={{ color: 'rgba(255, 255, 255, 0.9)', fontSize: '16px' }}>
                  Secure Test Administration Platform
                </Text>

                {/* Feature Icons */}
                <div
                  style={{
                    marginTop: '48px',
                    display: 'flex',
                    justifyContent: 'center',
                    gap: '32px',
                  }}
                >
                  <div style={{ textAlign: 'center' }}>
                    <DashboardOutlined
                      style={{
                        fontSize: '32px',
                        color: 'white',
                        marginBottom: '8px',
                      }}
                    />
                    <div style={{ color: 'white', fontSize: '12px' }}>Dashboard</div>
                  </div>
                  <div style={{ textAlign: 'center' }}>
                    <BarChartOutlined
                      style={{
                        fontSize: '32px',
                        color: 'white',
                        marginBottom: '8px',
                      }}
                    />
                    <div style={{ color: 'white', fontSize: '12px' }}>Analytics</div>
                  </div>
                  <div style={{ textAlign: 'center' }}>
                    <SafetyOutlined
                      style={{
                        fontSize: '32px',
                        color: 'white',
                        marginBottom: '8px',
                      }}
                    />
                    <div style={{ color: 'white', fontSize: '12px' }}>Security</div>
                  </div>
                </div>
              </div>
            </div>
          </Col>

          {/* Right Side - Login Form Section */}
          <Col xs={24} md={12}>
            <div
              style={{
                padding: '60px 50px',
                height: '100%',
                display: 'flex',
                flexDirection: 'column',
                justifyContent: 'center',
              }}
            >
              <div style={{ marginBottom: 40 }}>
                <Title level={3} style={{ margin: 0, color: '#1a1a1a' }}>
                  Welcome Back
                </Title>
                <Text type="secondary" style={{ fontSize: '15px' }}>
                  Admin Portal
                </Text>
              </div>

              <Form
                form={form}
                name="admin_login"
                onFinish={onFinish}
                layout="vertical"
                autoComplete="off"
              >
                <Form.Item
                  label={<span style={{ fontSize: '13px', fontWeight: 500 }}>USERNAME</span>}
                  name="username"
                  rules={[
                    { required: true, message: 'Please input your username!' },
                    { min: 3, message: 'Username must be at least 3 characters' },
                  ]}
                >
                  <Input
                    prefix={<UserOutlined style={{ color: '#bfbfbf' }} />}
                    placeholder="Username"
                    size="large"
                    style={{ borderRadius: '8px' }}
                  />
                </Form.Item>

                <Form.Item
                  label={<span style={{ fontSize: '13px', fontWeight: 500 }}>PASSWORD</span>}
                  name="password"
                  rules={[
                    { required: true, message: 'Please input your password!' },
                    { min: 6, message: 'Password must be at least 6 characters' },
                  ]}
                >
                  <Input.Password
                    prefix={<LockOutlined style={{ color: '#bfbfbf' }} />}
                    placeholder="Password"
                    size="large"
                    style={{ borderRadius: '8px' }}
                  />
                </Form.Item>

                <Form.Item style={{ marginBottom: 0, marginTop: 32 }}>
                  <Button
                    type="primary"
                    htmlType="submit"
                    loading={loading}
                    block
                    size="large"
                    style={{
                      background: '#1890ff',
                      border: 'none',
                      borderRadius: '8px',
                      height: '48px',
                      fontSize: '16px',
                      fontWeight: 500,
                    }}
                  >
                    {loading ? 'Signing in...' : 'Sign in'}
                  </Button>
                </Form.Item>
              </Form>
            </div>
          </Col>
        </Row>
      </Card>
    </div>
  );
};

export default AdminLogin;