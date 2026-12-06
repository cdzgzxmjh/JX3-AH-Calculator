import { useEffect, useState } from 'react';
import { Input, Text } from '@tarojs/components';

export default function PriceInput(props) {
  const [val, setVal] = useState(props.value == null ? '' : String(props.value));

  useEffect(function () {
    setVal(props.value == null ? '' : String(props.value));
  }, [props.value]);

  function commit() {
    if (props.onSave) props.onSave(val);
  }

  if (props.locked) {
    return (
      <Text className='price-box price-locked' title={props.title || '系统商店价，不可修改'}>
        {props.value == null || props.value === '' ? '—' : props.value} · 锁
      </Text>
    );
  }

  return (
    <Input
      className='price-box'
      type='digit'
      value={val}
      placeholder='未定价'
      placeholderStyle='color:#475569'
      maxlength={12}
      onInput={function (e) { setVal(e.detail.value); }}
      onBlur={commit}
      onConfirm={commit}
    />
  );
}
