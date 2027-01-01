// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  activeTabForPath,
  goBack,
  hasPreviousAppPage,
  isMainTabPath,
  MAIN_TAB_PATHS,
  medicalCardPetId,
  parentOfRoute,
} from '../../src/utils/navigation'

describe('medicalCardPetId', () => {
  it('находит питомца по адресу медкарты', () => {
    expect(medicalCardPetId('/pets/p1/medical-card')).toBe('p1')
  })

  it('находит питомца с закрывающим слэшем', () => {
    expect(medicalCardPetId('/pets/p1/medical-card/')).toBe('p1')
  })

  it('на экране профиля питомца не находит', () => {
    expect(medicalCardPetId('/pets/p1/medical-profile')).toBeNull()
  })

  it('на адресе части медкарты находит того же питомца', () => {
    expect(medicalCardPetId('/pets/p1/medical-card/records')).toBe('p1')
  })

  it('на пустом адресе не находит', () => {
    expect(medicalCardPetId('/')).toBeNull()
  })
})

describe('isMainTabPath', () => {
  it('нижние вкладки считаются главными', () => {
    for (const path of MAIN_TAB_PATHS) {
      expect(isMainTabPath(path)).toBe(true)
    }
  })

  it('медкарта питомца тоже вкладка', () => {
    expect(isMainTabPath('/pets/p1/medical-card')).toBe(true)
  })

  it('экран поверх вкладки не вкладка', () => {
    expect(isMainTabPath('/pets/p1')).toBe(false)
    expect(isMainTabPath('/form/weight')).toBe(false)
  })
})

describe('activeTabForPath', () => {
  it('сопоставляет вложенные экраны их родительской вкладке', () => {
    expect(activeTabForPath('/')).toBe('feed')
    expect(activeTabForPath('/form/weight')).toBe('feed')
    expect(activeTabForPath('/form/feeding/123')).toBe('feed')
    expect(activeTabForPath('/medications')).toBe('medications')
    expect(activeTabForPath('/medications/new')).toBe('medications')
    expect(activeTabForPath('/medications/m1/edit')).toBe('medications')
    expect(activeTabForPath('/documents')).toBe('documents')
    expect(activeTabForPath('/documents/new')).toBe('documents')
    expect(activeTabForPath('/documents/d1/edit')).toBe('documents')
    expect(activeTabForPath('/medical-card')).toBe('medical')
    expect(activeTabForPath('/pets/p1/medical-card')).toBe('medical')
    expect(activeTabForPath('/pets/p1/medical-records/new')).toBe('medical')
    expect(activeTabForPath('/pets/p1/visit-prep')).toBe('medical')
    expect(activeTabForPath('/settings')).toBe('settings')
    expect(activeTabForPath('/settings/email')).toBe('settings')
    expect(activeTabForPath('/pets')).toBe('settings')
    expect(activeTabForPath('/pets/new')).toBe('settings')
    expect(activeTabForPath('/event-types/new')).toBe('settings')
    expect(activeTabForPath('/admin')).toBe('settings')
  })
})

describe('parentOfRoute', () => {
  it('возвращает null для главных вкладок', () => {
    expect(parentOfRoute('/', 'p1')).toBeNull()
    expect(parentOfRoute('/medications', 'p1')).toBeNull()
    expect(parentOfRoute('/documents', 'p1')).toBeNull()
    expect(parentOfRoute('/settings', 'p1')).toBeNull()
    expect(parentOfRoute('/pets/p1/medical-card', 'p1')).toBeNull()
  })

  it('возвращает понятный родительский раздел и подпись для подэкранов', () => {
    expect(parentOfRoute('/form/weight', 'p1')).toEqual({ path: '/', label: 'Лента' })
    expect(parentOfRoute('/medications/new', 'p1')).toEqual({ path: '/medications', label: 'Лекарства' })
    expect(parentOfRoute('/documents/d1/edit', 'p1')).toEqual({ path: '/documents', label: 'Документы' })
    expect(parentOfRoute('/pets/p1/medical-profile', 'p1')).toEqual({ path: '/pets/p1/medical-card', label: 'Медкарта' })
    expect(parentOfRoute('/pets/p1/edit', 'p1')).toEqual({ path: '/pets', label: 'Мои питомцы' })
    expect(parentOfRoute('/pets', 'p1')).toEqual({ path: '/settings', label: 'Настройки' })
    expect(parentOfRoute('/settings/assistants/new', 'p1')).toEqual({
      path: '/settings/assistants',
      label: 'Доступ для ассистентов',
    })
    expect(parentOfRoute('/admin/users/new', 'p1')).toEqual({ path: '/admin', label: 'Пользователи' })
  })
})

describe('hasPreviousAppPage', () => {
  afterEach(() => {
    window.history.replaceState(null, '', '/')
  })

  it('на первой странице приложения назад некуда', () => {
    window.history.replaceState(null, '', '/')
    expect(hasPreviousAppPage()).toBe(false)
  })

  it('после перехода внутри приложения есть куда назад', () => {
    window.history.replaceState({ idx: 1 }, '', '/')
    expect(hasPreviousAppPage()).toBe(true)
  })
})

describe('goBack', () => {
  afterEach(() => {
    window.history.replaceState(null, '', '/')
  })

  it('возвращается назад, когда есть своя предыдущая страница', () => {
    window.history.replaceState({ idx: 2 }, '', '/')
    const navigate = vi.fn()
    goBack(navigate as never, '/pets')
    expect(navigate).toHaveBeenCalledWith(-1)
  })

  it('с запасным адресом, когда предыдущей страницы нет', () => {
    window.history.replaceState(null, '', '/')
    const navigate = vi.fn()
    goBack(navigate as never, '/pets')
    expect(navigate).toHaveBeenCalledWith('/pets', { replace: true })
  })
})
