import React, { useState, useEffect } from 'react';
import {
  Modal,
  Form,
  Input,
  Select,
  Button,
  message,
  InputNumber,
  Row,
  Col,
  Card,
  Space,
  Typography,
  Checkbox,
} from 'antd';
import {
  UserOutlined,
  MailOutlined,
  PhoneOutlined,
  TrophyOutlined,
  BookOutlined,
  ClockCircleOutlined,
  FileTextOutlined,
  CheckCircleOutlined,
  CopyOutlined,
  PlusOutlined,
} from '@ant-design/icons';
import apiService from '../../service/apiService';

const { Text } = Typography;
const { Option } = Select;

const ROLE_OPTIONS = [
  { label: 'Web Development', value: 'WebDevelopment' },
  { label: 'Python', value: 'Python' },
  { label: 'HR', value: 'HR' },
  { label: 'Marketing', value: 'Marketing' },
  { label: 'AI/ML', value: 'AI/ML' },
];

interface CreateTestModalProps {
  visible: boolean;
  onClose: () => void;
  onSuccess: () => void;
}

const CreateTestModal: React.FC<CreateTestModalProps> = ({ visible, onClose, onSuccess }) => {
  const [form] = Form.useForm();
  const [loading, setLoading] = useState(false);
  const [testLink, setTestLink] = useState('');
  const [autoClose, setAutoClose] = useState(false);

  useEffect(() => {
    if (visible) {
      form.setFieldsValue({
        difficulty: 'easy',
        experience_level: 'junior',
        duration: 60,
        numQuestions: 5,
        role_subject: 'WebDevelopment',
      });
      setTestLink('');
    }
  }, [visible, form]);

  const onlyDigitsMax10 = (e: React.ChangeEvent<HTMLInputElement>) =>
    e.target.value.replace(/\D/g, '').slice(0, 10);

  const onFinish = async (values: any) => {
    setLoading(true);
    try {
      const { token } = await apiService.createTest(values);

      if (token) {
        const generatedLink = `${window.location.origin}/test/${token}`;
        setTestLink(generatedLink);
        message.success('Test created successfully!');
        onSuccess(); // Refresh the tests list

        // Auto-close if enabled
        if (autoClose) {
          setTimeout(() => {
            handleClose();
          }, 3000); // Close after 3 seconds
        }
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

  const handleClose = () => {
    form.resetFields();
    setTestLink('');
    onClose();
  };

  const handleCreateAnother = () => {
    form.resetFields();
    form.setFieldsValue({
      difficulty: 'easy',
      experience_level: 'junior',
      duration: 60,
      numQuestions: 5,
      role_subject: 'WebDevelopment',
    });
    setTestLink('');
  };

  return (
    <Modal
      title="Create New Test"
      open={visible}
      onCancel={handleClose}
      footer={null}
      width={800}
      destroyOnClose
    >
      <Form form={form} layout="vertical" onFinish={onFinish} requiredMark={false}>
        {/* Candidate Information Section */}
        <Card
          type="inner"
          title={
            <Space>
              <UserOutlined />
              <Text strong>Candidate Information</Text>
            </Space>
          }
          style={{ marginBottom: '16px' }}
        >
          <Row gutter={16}>
            <Col xs={24} md={12}>
              <Form.Item
                name="candidate_name"
                label="Full Name"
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
                <Input prefix={<UserOutlined />} placeholder="John Doe" maxLength={80} />
              </Form.Item>
            </Col>

            <Col xs={24} md={12}>
              <Form.Item
                name="email"
                label="Email Address"
                rules={[
                  { required: true, message: 'Please enter the email' },
                  { type: 'email', message: 'Invalid email address' },
                ]}
              >
                <Input prefix={<MailOutlined />} placeholder="john@example.com" />
              </Form.Item>
            </Col>

            <Col xs={24} md={12}>
              <Form.Item
                name="phone"
                label="Phone Number"
                getValueFromEvent={onlyDigitsMax10}
                rules={[
                  { required: true, message: 'Please enter the phone number' },
                  { pattern: /^\d{10}$/, message: 'Phone must be exactly 10 digits' },
                ]}
              >
                <Input
                  prefix={<PhoneOutlined />}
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
                rules={[{ required: true, message: 'Please select an experience level' }]}
              >
                <Select suffixIcon={<TrophyOutlined />}>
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
              <BookOutlined />
              <Text strong>Test Configuration</Text>
            </Space>
          }
          style={{ marginBottom: '16px' }}
        >
          <Row gutter={16}>
            <Col xs={24} md={12}>
              <Form.Item
                name="role_subject"
                label="Role / Subject"
                rules={[{ required: true, message: 'Please select the role or subject' }]}
              >
                <Select options={ROLE_OPTIONS} placeholder="Select a role/subject" showSearch optionFilterProp="label" />
              </Form.Item>
            </Col>

            <Col xs={24} md={12}>
              <Form.Item
                name="difficulty"
                label="Difficulty Level"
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
                  prefix={<ClockCircleOutlined />}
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
                  prefix={<FileTextOutlined />}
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
        {!testLink && (
          <>
            <Form.Item style={{ marginBottom: '8px' }}>
              <Button
                type="primary"
                htmlType="submit"
                loading={loading}
                icon={<CheckCircleOutlined />}
                style={{ width: '100%' }}
                disabled={!!testLink}
              >
                {loading ? 'Creating Test...' : 'Create Test'}
              </Button>
            </Form.Item>
            <Form.Item style={{ marginBottom: 0 }}>
              <Checkbox
                checked={autoClose}
                onChange={(e) => setAutoClose(e.target.checked)}
              >
                Auto-close modal after test creation (3 seconds)
              </Checkbox>
            </Form.Item>
          </>
        )}

        {/* Success Section with Test Link */}
        {testLink && (
          <>
            <Card
              type="inner"
              style={{
                marginTop: '16px',
                backgroundColor: '#f6ffed',
                border: '1px solid #b7eb8f',
              }}
            >
              <Space direction="vertical" size="middle" style={{ width: '100%' }}>
                <Space>
                  <CheckCircleOutlined style={{ color: '#52c41a', fontSize: '20px' }} />
                  <Text strong style={{ color: '#52c41a' }}>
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
                      prefix={<FileTextOutlined />}
                    />
                    <Button
                      type="primary"
                      icon={<CopyOutlined />}
                      onClick={copyToClipboard}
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

            {/* Action Buttons after Success */}
            <Space style={{ width: '100%', marginTop: '16px', justifyContent: 'flex-end' }}>
              <Button onClick={handleClose}>
                Close
              </Button>
              <Button type="primary" icon={<PlusOutlined />} onClick={handleCreateAnother}>
                Create Another Test
              </Button>
            </Space>
          </>
        )}
      </Form>
    </Modal>
  );
};

export default CreateTestModal;
