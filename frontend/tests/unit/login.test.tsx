// @vitest-environment jsdom
import { cleanup, fireEvent, render } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Login } from '../../src/pages/Login';

const mockLogin = vi.fn();

vi.mock('../../src/hooks/useAuth', () => ({
  useAuth: () => ({ login: mockLogin, username: null }),
}));

afterEach(() => {
  cleanup();
  mockLogin.mockReset();
});

function renderLogin() {
  return render(
    <MemoryRouter initialEntries={['/login']}>
      <Login />
    </MemoryRouter>,
  );
}

describe('Login static layout and validation', () => {
  it('reserves description slots for both fields with no initial errors', () => {
    const { container } = renderLogin();
    expect(container.querySelectorAll('.md-form-item__description').length).toBe(2);
    expect(container.querySelectorAll('.field-error').length).toBe(0);
  });

  it('does not show errors or mark fields invalid on focus and blur while empty', () => {
    const { container, getByLabelText, queryByText } = renderLogin();
    const username = getByLabelText('Логин');
    const password = getByLabelText('Пароль');

    fireEvent.focus(username);
    fireEvent.blur(username);
    fireEvent.focus(password);
    fireEvent.blur(password);

    expect(queryByText('Введите логин')).toBeNull();
    expect(queryByText('Введите пароль')).toBeNull();
    expect(username.getAttribute('aria-invalid')).toBeNull();
    expect(password.getAttribute('aria-invalid')).toBeNull();
    expect(container.querySelectorAll('.md-form-item__description').length).toBe(2);
  });

  it('shows errors on empty submit and keeps both reserved description slots when typing', () => {
    const { container, getByLabelText, getByText, queryByText } = renderLogin();
    const username = getByLabelText('Логин');
    const password = getByLabelText('Пароль');

    fireEvent.click(getByText('Войти'));
    expect(queryByText('Введите логин')).toBeTruthy();
    expect(queryByText('Введите пароль')).toBeTruthy();
    expect(username.getAttribute('aria-invalid')).toBe('true');
    expect(password.getAttribute('aria-invalid')).toBe('true');

    fireEvent.change(username, { target: { value: 'demo' } });
    expect(queryByText('Введите логин')).toBeNull();
    expect(queryByText('Введите пароль')).toBeTruthy();
    expect(username.getAttribute('aria-invalid')).toBeNull();
    expect(password.getAttribute('aria-invalid')).toBe('true');
    expect(container.querySelectorAll('.md-form-item__description').length).toBe(2);
  });
});
