import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Form,
  Input,
  Select,
  Button,
  Card,
  Typography,
  message,
  Divider,
  InputNumber,
  Row,
  Col,
  Space,
} from 'antd';
import {
  UserOutlined,
  MailOutlined,
  PhoneOutlined,
  TrophyOutlined,
  BookOutlined,
  DashboardOutlined,
  ClockCircleOutlined,
  FileTextOutlined,
  CheckCircleOutlined,
  CopyOutlined,
  LogoutOutlined,
  ArrowLeftOutlined,
} from '@ant-design/icons';
import apiService from '../../service/apiService';

const { Title, Text } = Typography;
const { Option } = Select;

const ROLE_OPTIONS = [
  { label: 'Web Development', value: 'WebDevelopment' },
  { label: 'Python', value: 'Python' },
  { label: 'HR', value: 'HR' },
  { label: 'Marketing', value: 'Marketing' },
  { label: 'AI/ML', value: 'AI/ML' },
];

const AdminForm: React.FC = () => {
  const [form] = Form.useForm();
  const [loading, setLoading] = useState(false);
  const [testLink, setTestLink] = useState('');
  const navigate = useNavigate();

  // ✅ JWT Authentication Check
  useEffect(() => {
    const token = localStorage.getItem('jwt');
    if (!token) {
      message.warning('Please login to access admin panel');
      navigate('/admin/login');
      return;
    }

    // Check if token is expired
    try {
      const payload = JSON.parse(atob(token.split('.')[1]));
      const exp = payload.exp * 1000;
      if (Date.now() >= exp) {
        message.error('Session expired. Please login again.');
        localStorage.removeItem('jwt');
        navigate('/admin/login');
      }
    } catch (error) {
      message.error('Invalid session. Please login again.');
      localStorage.removeItem('jwt');
      navigate('/admin/login');
    }
  }, [navigate]);

  useEffect(() => {
    form.setFieldsValue({
      difficulty: 'easy',
      experience_level: 'junior',
      duration: 60,
      numQuestions: 5,
      role_subject: 'WebDevelopment',
    });
  }, [form]);

  // Strip non-digits and clamp to length 10 while typing
  const onlyDigitsMax10 = (e: React.ChangeEvent<HTMLInputElement>) =>
    e.target.value.replace(/\D/g, '').slice(0, 10);

  const onFinish = async (values: any) => {
    setLoading(true);
    try {
      // ✅ Hit Flask @8000 via apiService (uses VITE_API_BASE_URL)
      const { token } = await apiService.createTest(values);

      if (token) {
        setTestLink(`${window.location.origin}/test/${token}`);
        message.success('Test created successfully!');
      } else {
        message.error('Test created but no token received.');
      }
    } catch (err: any) {
      message.error(err?.message || 'Error creating test. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  const copyToClipboard = () => {
    navigator.clipboard.writeText(testLink);
    message.success('Link copied to clipboard!');
  };

  const handleLogout = () => {
    localStorage.removeItem('jwt');
    message.success('Logged out successfully');
    navigate('/admin/login');
  };

  return (
    <div
      style={{
        minHeight: '100vh',
        background: 'linear-gradient(135deg, #f5f7fa 0%, #c3cfe2 100%)',
        display: 'flex',
        justifyContent: 'center',
        alignItems: 'center',
        padding: '40px 20px',
      }}
    >
      <Card
        style={{
          maxWidth: '900px',
          width: '100%',
          boxShadow: '0 20px 60px rgba(0, 112, 255, 0.15)',
          borderRadius: '16px',
          border: '1px solid rgba(0, 112, 255, 0.1)',
        }}
        bodyStyle={{ padding: '48px' }}
      >
        {/* Navigation Buttons */}
        <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '16px' }}>
          <Button
            icon={<ArrowLeftOutlined />}
            onClick={() => navigate('/admin/dashboard')}
          >
            Back to Dashboard
          </Button>
          <Button
            icon={<LogoutOutlined />}
            onClick={handleLogout}
            danger
          >
            Logout
          </Button>
        </div>

        {/* Header Section */}
        <Space direction="vertical" size="small" style={{ width: '100%', marginBottom: '32px' }}>
          <Title level={2} style={{ margin: 0, color: '#0070FF', textAlign: 'center' }}>
            <DashboardOutlined style={{ marginRight: '12px' }} />
            Test Creation Dashboard
          </Title>
          <Text type="secondary" style={{ textAlign: 'center', display: 'block', fontSize: '15px' }}>
            Configure and generate a new candidate assessment
          </Text>
        </Space>

        <Divider style={{ margin: '0 0 32px 0' }} />

        <Form form={form} layout="vertical" onFinish={onFinish} size="large" requiredMark={false}>
          {/* Candidate Information Section */}
          <Card
            type="inner"
            title={
              <Space>
                <UserOutlined style={{ color: '#0070FF' }} />
                <Text strong style={{ fontSize: '16px' }}>Candidate Information</Text>
              </Space>
            }
            style={{ marginBottom: '24px', backgroundColor: '#fafbfc' }}
          >
            <Row gutter={16}>
              <Col xs={24} md={12}>
                <Form.Item
                  name="candidate_name"
                  label="Full Name"
                  hasFeedback
                  rules={[
                    { required: true, message: 'Please enter the name' },
                    {
                      validator: (_, value) =>
                        value && value.trim().length >= 5
                          ? Promise.resolve()
                          : Promise.reject(new Error('Name must be at least 5 characters')),
                    },
                  ]}
                >
                  <Input prefix={<UserOutlined style={{ color: '#0070FF' }} />} placeholder="John Doe" maxLength={80} />
                </Form.Item>
              </Col>

              <Col xs={24} md={12}>
                <Form.Item
                  name="email"
                  label="Email Address"
                  hasFeedback
                  rules={[
                    { required: true, message: 'Please enter the email' },
                    { type: 'email', message: 'Invalid email address' },
                  ]}
                >
                  <Input prefix={<MailOutlined style={{ color: '#0070FF' }} />} placeholder="john@example.com" />
                </Form.Item>
              </Col>

              <Col xs={24} md={12}>
                <Form.Item
                  name="phone"
                  label="Phone Number"
                  hasFeedback
                  getValueFromEvent={onlyDigitsMax10}
                  rules={[
                    { required: true, message: 'Please enter the phone number' },
                    { pattern: /^\d{10}$/, message: 'Phone must be exactly 10 digits' },
                  ]}
                >
                  <Input
                    prefix={<PhoneOutlined style={{ color: '#0070FF' }} />}
                    placeholder="9876543210"
                    inputMode="numeric"
                    maxLength={10}
                    autoComplete="tel"
                  />
                </Form.Item>
              </Col>

              <Col xs={24} md={12}>
                <Form.Item
                  name="experience_level"
                  label="Experience Level"
                  hasFeedback
                  rules={[{ required: true, message: 'Please select an experience level' }]}
                >
                  <Select suffixIcon={<TrophyOutlined style={{ color: '#0070FF' }} />}>
                    <Option value="junior">Junior</Option>
                    <Option value="mid">Mid</Option>
                    <Option value="senior">Senior</Option>
                  </Select>
                </Form.Item>
              </Col>
            </Row>
          </Card>

          {/* Test Configuration Section */}
          <Card
            type="inner"
            title={
              <Space>
                <BookOutlined style={{ color: '#0070FF' }} />
                <Text strong style={{ fontSize: '16px' }}>Test Configuration</Text>
              </Space>
            }
            style={{ marginBottom: '24px', backgroundColor: '#fafbfc' }}
          >
            <Row gutter={16}>
              <Col xs={24} md={12}>
                <Form.Item
                  name="role_subject"
                  label="Role / Subject"
                  hasFeedback
                  rules={[{ required: true, message: 'Please select the role or subject' }]}
                >
                  <Select options={ROLE_OPTIONS} placeholder="Select a role/subject" showSearch optionFilterProp="label" />
                </Form.Item>
              </Col>

              <Col xs={24} md={12}>
                <Form.Item
                  name="difficulty"
                  label="Difficulty Level"
                  hasFeedback
                  rules={[{ required: true, message: 'Please select a difficulty' }]}
                >
                  <Select>
                    <Option value="easy">Easy</Option>
                    <Option value="medium">Medium</Option>
                    <Option value="hard">Hard</Option>
                  </Select>
                </Form.Item>
              </Col>

              <Col xs={24} md={12}>
                <Form.Item
                  name="duration"
                  label="Test Duration (minutes)"
                  hasFeedback
                  rules={[
                    { required: true, message: 'Please set a duration' },
                    {
                      validator: (_, value) =>
                        Number.isInteger(value) && value > 0
                          ? Promise.resolve()
                          : Promise.reject(new Error('Duration must be a positive integer')),
                    },
                  ]}
                >
                  <InputNumber
                    prefix={<ClockCircleOutlined style={{ color: '#0070FF' }} />}
                    placeholder="e.g., 60"
                    min={1}
                    max={600}
                    style={{ width: '100%' }}
                    step={1}
                  />
                </Form.Item>
              </Col>

              <Col xs={24} md={12}>
                <Form.Item
                  name="numQuestions"
                  label="Number of Questions"
                  hasFeedback
                  rules={[
                    { required: true, message: 'Please set number of questions' },
                    {
                      validator: (_, value) =>
                        Number.isInteger(value) && value > 0
                          ? Promise.resolve()
                          : Promise.reject(new Error('Number of questions must be a positive integer')),
                    },
                  ]}
                >
                  <InputNumber
                    prefix={<FileTextOutlined style={{ color: '#0070FF' }} />}
                    placeholder="e.g., 5"
                    min={1}
                    max={100}
                    style={{ width: '100%' }}
                    step={1}
                  />
                </Form.Item>
              </Col>
            </Row>
          </Card>

          {/* Submit Button */}
          <Form.Item style={{ marginBottom: 0 }}>
            <Button
              type="primary"
              htmlType="submit"
              loading={loading}
              icon={<CheckCircleOutlined />}
              style={{
                width: '100%',
                height: '50px',
                fontSize: '16px',
                fontWeight: 600,
                backgroundColor: '#0070FF',
                borderColor: '#0070FF',
                boxShadow: '0 4px 12px rgba(0, 112, 255, 0.3)',
              }}
            >
              {loading ? 'Creating Test...' : 'Create Test'}
            </Button>
          </Form.Item>

          {/* Success Section with Test Link */}
          {testLink && (
            <Card
              type="inner"
              style={{
                marginTop: '32px',
                backgroundColor: '#f6ffed',
                border: '1px solid #b7eb8f',
              }}
            >
              <Space direction="vertical" size="middle" style={{ width: '100%' }}>
                <Space>
                  <CheckCircleOutlined style={{ color: '#52c41a', fontSize: '20px' }} />
                  <Text strong style={{ fontSize: '16px', color: '#52c41a' }}>
                    Test Created Successfully!
                  </Text>
                </Space>

                <div>
                  <Text strong style={{ display: 'block', marginBottom: '8px' }}>
                    Candidate Test Link:
                  </Text>
                  <Input.Group compact style={{ display: 'flex' }}>
                    <Input
                      value={testLink}
                      readOnly
                      style={{ flex: 1 }}
                      prefix={<FileTextOutlined style={{ color: '#0070FF' }} />}
                    />
                    <Button
                      type="primary"
                      icon={<CopyOutlined />}
                      onClick={copyToClipboard}
                      style={{ backgroundColor: '#0070FF', borderColor: '#0070FF' }}
                    >
                      Copy
                    </Button>
                  </Input.Group>
                  <a
                    href={testLink}
                    target="_blank"
                    rel="noopener noreferrer"
                    style={{ fontSize: '13px', marginTop: '8px', display: 'inline-block' }}
                  >
                    Open test link in new tab →
                  </a>
                </div>
              </Space>
            </Card>
          )}
        </Form>
      </Card>
    </div>
  );
};

export default AdminForm;
